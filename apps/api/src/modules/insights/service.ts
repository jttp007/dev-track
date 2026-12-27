import type { z } from 'zod';
import { addDays, dateIn, daysBetween, startOfDay, TaskStatus, weekStart, type InsightQuery } from '@devtrack/shared';
import type { Consumer } from '../../platform/broker.ts';
import type { Ctx } from '../../platform/context.ts';
import { db, transaction } from '../../platform/db.ts';
import * as activity from '../activity/service.ts';
import * as sprints from '../sprints/service.ts';
import * as tasks from '../tasks/service.ts';
import * as repo from './repository.ts';

/** The message only says which task to look at. The events in the database say what happened. */
export const consumer: Consumer = {
  name: 'spans', patterns: ['task.created', 'task.status_changed'],
  handle: async (message) => { await transaction((tx) => repo.rebuildSpans(tx, message.entity.id)); },
};
export const rebuildAll = () => transaction(async (tx) => {
  await repo.lockAllSpans(tx);
  return repo.rebuildSpans(tx);
});

const HISTORY_LIMIT = 1000;
export async function taskHistory(ctx: Ctx, taskId: string) {
  const task = await tasks.get(ctx, taskId);
  const [events, deployments, spans] = await Promise.all([activity.ofEntity(ctx, task.id, HISTORY_LIMIT), repo.deploymentsOf(db, ctx.workspace.id, task.id), repo.spansOf(db, ctx.workspace.id, task.id)]);
  const items = [
    ...events.items.map((event) => ({ kind: 'event' as const, at: event.occurredAt, event })),
    ...deployments.map(({ deployment: d }) => ({ kind: 'deployment' as const, at: d.finishedAt!, deployment: { id: d.id, environment: d.environment.name, isProduction: d.environment.isProduction, commitSha: d.commitSha, projectName: d.project.name } })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
  const seconds = new Map<TaskStatus, number>();
  for (const s of spans) seconds.set(s.status, (seconds.get(s.status) ?? 0) + ((s.exitedAt ?? ctx.now).getTime() - s.enteredAt.getTime()) / 1000);
  return { items, truncated: events.truncated, timeInStatus: TaskStatus.options.flatMap((status) => (seconds.has(status) ? [{ status, seconds: Math.round(seconds.get(status)!) }] : [])) };
}

export async function sprintFlow(ctx: Ctx, sprintId: string) {
  const [sprint, rows] = await Promise.all([sprints.get(ctx, sprintId), repo.flow(db, ctx.workspace.id, sprintId)]);
  const links = new Map<string, { origin: (typeof rows)[number]['origin']; end: (typeof rows)[number]['end']; count: number }>();
  for (const { origin, end } of rows) {
    const link = links.get(origin + end) ?? { origin, end, count: 0 };
    links.set(origin + end, { ...link, count: link.count + 1 });
  }
  return { sprint: { id: sprint.id, name: sprint.name, state: sprint.state }, items: rows.map(({ id, key, title, origin, end }) => ({ task: { id, key, title }, origin, end })), links: [...links.values()] };
}

/** The state at the start, then at the end of each local day. Days that are not over yet show the state now; later days are empty. */
export async function burndown(ctx: Ctx, sprintId: string) {
  const sprint = await sprints.get(ctx, sprintId);
  if (!sprint.startedAt) return { days: [] };
  const zone = ctx.workspace.timeZone;
  const end = sprint.completedAt ?? ctx.now;
  const first = dateIn(sprint.startedAt, zone);
  const last = [sprint.endsOn, dateIn(end, zone)].sort().at(-1)!;
  // One day before the first: the plan at the moment of the start.
  const dates = Array.from({ length: Math.min(daysBetween(first, last), 366) + 2 }, (_, i) => addDays(first, i - 1));
  const lastDate = dateIn(end, zone);
  const instantOf = (date: string, i: number) => (i === 0 ? sprint.startedAt! : date === lastDate ? end : new Date(startOfDay(addDays(date, 1), zone).getTime() - 1));
  const past = dates.filter((date, i) => i === 0 || date <= lastDate);
  const rows = await repo.burndown(db, ctx.workspace.id, sprintId, past.map(instantOf));
  const planned = rows[0]!;
  const span = Math.max(1, daysBetween(first, sprint.endsOn) + 1);
  return {
    days: dates.map((date, i) => {
      const row = i < past.length ? rows.find((r) => r.at.getTime() === instantOf(date, i).getTime()) : undefined;
      const left = Math.max(0, 1 - i / span);
      return {
        date, remaining: row ? { tasks: row.open_tasks, points: row.open_points } : null, scope: row ? { tasks: row.tasks, points: row.points } : null,
        ideal: { tasks: planned.tasks * left, points: planned.points * left },
      };
    }),
  };
}

/** Linear interpolation between the neighbours, like percentile_cont in PostgreSQL. */
export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) * p;
  const [low, high] = [sorted[Math.floor(at)]!, sorted[Math.ceil(at)]!];
  return low + (high - low) * (at - Math.floor(at));
}

type Period = z.output<typeof InsightQuery>;
const range = (ctx: Ctx, { projectId, from, to }: Period) => [ctx.workspace.id, projectId ?? null, startOfDay(from, ctx.workspace.timeZone), startOfDay(addDays(to, 1), ctx.workspace.timeZone)] as const;

export async function cycleTime(ctx: Ctx, query: Period) {
  const rows = await repo.finished(db, ...range(ctx, query));
  const measured = rows.filter((r): r is typeof r & { hours: number } => r.hours !== null);
  const hours = measured.map((r) => r.hours);
  const first = weekStart(query.from);
  const inWeek = (at: Date) => weekStart(dateIn(at, ctx.workspace.timeZone));
  return {
    from: query.from, to: query.to, finished: rows.length, measured: measured.length, medianHours: percentile(hours, 0.5), p85Hours: percentile(hours, 0.85),
    weekly: Array.from({ length: Math.floor(daysBetween(first, query.to) / 7) + 1 }, (_, i) => {
      const week = addDays(first, 7 * i);
      return { weekStart: week, medianHours: percentile(measured.filter((r) => inWeek(r.completed_at) === week).map((r) => r.hours), 0.5), finished: rows.filter((r) => inWeek(r.completed_at) === week).length };
    }),
    timeInStatus: rows.length ? TaskStatus.options.flatMap((status) => {
      const total = rows.reduce((sum, r) => sum + (r.in_status?.[status] ?? 0), 0);
      return total > 0 ? [{ status, averageHours: total / rows.length }] : [];
    }) : [],
    slowest: [...measured].sort((a, b) => b.hours - a.hours).slice(0, 5).map(({ id, key, title, hours }) => ({ task: { id, key, title }, hours })),
  };
}

/** Started work that has been in its status for the longest time. */
export const waiting = async (ctx: Ctx, projectId?: string) => ({
  items: (await repo.waiting(db, ctx.workspace.id, projectId ?? null, 8)).map((r) => ({
    task: { id: r.id, key: r.key, title: r.title }, status: r.status, since: r.since, assignee: r.assignee_id ? { id: r.assignee_id, name: r.assignee_name! } : null,
  })),
});

export async function workDistribution(ctx: Ctx, query: Period) {
  const [finishedByType, open] = await Promise.all([repo.finishedByType(db, ...range(ctx, query)), repo.openByAssignee(db, ctx.workspace.id, query.projectId ?? null)]);
  return { from: query.from, to: query.to, finishedByType, openByAssignee: open.map(({ id, name, count }) => ({ assignee: id ? { id, name: name! } : null, count })) };
}
