import type { z } from 'zod';
import { dateIn, openStatuses, type CreateReport, type ReportContent, type TaskStatus } from '@devtrack/shared';
import type { Consumer } from '../../platform/broker.ts';
import { actingUser, today, type Ctx } from '../../platform/context.ts';
import { db, fromDay, toDay, transaction } from '../../platform/db.ts';
import { invalidTransition, notFound } from '../../platform/errors.ts';
import { enqueue, type JobData } from '../../platform/jobs.ts';
import * as activity from '../activity/service.ts';
import { listMilestones, requireOpenProject } from '../projects/service.ts';
import { velocity } from '../sprints/service.ts';
import { csvLine } from './csv.ts';
import * as repo from './repository.ts';

type Row = Awaited<ReturnType<typeof repo.list>>[number];
async function toDtos(rows: Row[]) {
  const names = new Map((await repo.userNames(db, [...new Set(rows.map((r) => r.requestedById))])).map((u) => [u.id, u.name]));
  return rows.map((r) => ({
    id: r.id, projectId: r.projectId, status: r.status, from: toDay(r.fromDate)!, to: toDay(r.toDate)!, requestedBy: { id: r.requestedById, name: names.get(r.requestedById) ?? '' }, createdAt: r.createdAt, finishedAt: r.finishedAt,
  }));
}
const label = (from: string, to: string, key: string) => `${key}, ${from} to ${to}`;

/** Saves the request and announces it. A worker builds the report, now or when it is back. */
export async function request(ctx: Ctx, input: z.output<typeof CreateReport>) {
  const report = await transaction(async (tx) => {
    const project = await requireOpenProject(tx, ctx, input.projectId);
    const row = await repo.create(tx, { workspaceId: ctx.workspace.id, projectId: project.id, requestedById: actingUser(ctx), fromDate: fromDay(input.from), toDate: fromDay(input.to), createdAt: ctx.now });
    await activity.record(tx, ctx, { type: 'report.requested', entity: { type: 'report', id: row.id, label: label(input.from, input.to, project.key) }, projectId: project.id, data: { from: input.from, to: input.to } });
    return row;
  });
  return (await toDtos([report]))[0]!;
}

export const list = async (ctx: Ctx, projectId: string) => ({ items: await toDtos(await repo.list(db, ctx.workspace.id, projectId)) });

export async function get(ctx: Ctx, id: string) {
  const row = await repo.find(db, ctx.workspace.id, id);
  if (!row) throw notFound('Report');
  return { ...(await toDtos([row]))[0]!, content: row.content as ReportContent | null };
}

export async function csv(ctx: Ctx, id: string) {
  const row = await repo.find(db, ctx.workspace.id, id);
  if (!row) throw notFound('Report');
  if (!row.csv) throw invalidTransition('This report is not ready yet');
  return { name: `${row.project.key}-tasks-${dateIn(row.finishedAt!, 'UTC')}.csv`, text: row.csv };
}

/** The fact "a report was requested" becomes work for one worker. */
export const consumer: Consumer = {
  name: 'reports', patterns: ['report.requested'],
  handle: async (message) => { await enqueue('reports', `report:${message.entity.id}`, { requestId: message.requestId, reportId: message.entity.id }); },
};

export async function build({ reportId, requestId }: JobData, lastAttempt: boolean) {
  const report = await repo.forJob(db, reportId!);
  if (!report || report.status === 'READY') return;
  await repo.update(db, report.id, { status: 'RUNNING' });
  try {
    const { project } = report;
    const now = new Date();
    const ctx: Ctx = { requestId: requestId!, now, actor: { type: 'SYSTEM', id: null }, workspace: { ...project.workspace, role: 'VIEWER' } };
    const [from, to] = [toDay(report.fromDate)!, toDay(report.toDate)!];
    const local = (at: Date) => dateIn(at, project.workspace.timeZone);
    const inPeriod = (at: Date | null) => at !== null && local(at) >= from && local(at) <= to;
    const [all, milestones, sprints] = await Promise.all([repo.tasks(db, report.workspaceId, project.id), listMilestones(ctx, project.id), velocity(ctx, project.id)]);
    const live = all.filter((t) => t.status !== 'CANCELED');
    const finished = live.filter((t) => inPeriod(t.completedAt));
    const overdue = live.filter((t) => t.status !== 'DONE' && t.dueDate && toDay(t.dueDate)! < today(ctx));
    const line = (t: (typeof all)[number], date: string) => ({ key: `${project.key}-${t.number}`, title: t.title, type: t.type, assignee: t.assignee?.user.name ?? null, date });
    const content: ReportContent = {
      now: {
        tasks: live.length, done: live.filter((t) => t.status === 'DONE').length, overdue: overdue.length,
        openByStatus: openStatuses.map((status: TaskStatus) => ({ status, count: live.filter((t) => t.status === status).length })),
      },
      period: { created: all.filter((t) => inPeriod(t.createdAt)).length, finished: finished.length, points: finished.reduce((sum, t) => sum + (t.estimate ?? 0), 0) },
      finished: finished.map((t) => line(t, local(t.completedAt!))),
      overdue: overdue.map((t) => line(t, toDay(t.dueDate)!)),
      milestones: milestones.items.map((m) => ({ name: m.name, dueDate: m.dueDate, completed: m.completedAt !== null, taskCount: m.taskCount, doneCount: m.doneCount })),
      sprints: sprints.items.filter((s) => inPeriod(s.completedAt)).map((s) => ({ name: s.name, plannedPoints: s.plannedPoints, completedPoints: s.completedPoints })),
    };
    // The mark at the start tells Excel that the text is UTF-8.
    const text = '\ufeff' + csvLine(['Key', 'Title', 'Type', 'Status', 'Priority', 'Assignee', 'Points', 'Due', 'Created', 'Finished']) +
      all.map((t) => csvLine([`${project.key}-${t.number}`, t.title, t.type, t.status, t.priority, t.assignee?.user.name, t.estimate, toDay(t.dueDate), local(t.createdAt), t.completedAt && local(t.completedAt)])).join('');
    await transaction(async (tx) => {
      if (!(await repo.update(tx, report.id, { status: 'READY', content, csv: text, finishedAt: now })).count) return;
      await activity.record(tx, ctx, {
        type: 'report.ready', entity: { type: 'report', id: report.id, label: label(from, to, project.key) }, projectId: project.id,
        data: { requestedById: report.requestedById, link: `projects/${project.key}/reports/${report.id}` },
      });
    });
  } catch (error) {
    if (lastAttempt) await repo.update(db, report.id, { status: 'FAILED', finishedAt: new Date() });
    throw error;
  }
}
