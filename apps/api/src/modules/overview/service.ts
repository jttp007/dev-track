import { addDays, startOfDay, weekStart } from '@devtrack/shared';
import { today, type Ctx } from '../../platform/context.ts';
import type { Consumer } from '../../platform/broker.ts';
import { db } from '../../platform/db.ts';
import { cached, drop } from '../../platform/redis.ts';
import * as activity from '../activity/service.ts';
import * as projects from '../projects/service.ts';
import * as tasks from '../tasks/service.ts';
import * as repo from './repository.ts';

const WEEKS = 12;

const cacheName = (workspaceId: string) => `overview:${workspaceId}`;
/** The page is the same for everyone in the workspace, so one copy serves all. It lives for a minute at most. */
export const overview = (ctx: Ctx, projectId?: string) => cached(cacheName(ctx.workspace.id), projectId ?? 'all', 60, () => load(ctx, projectId));

/** Called by the API after a change, so people see their own work at once. */
export const forget = (workspaceId: string) => drop(cacheName(workspaceId)).catch(() => undefined);
/** Repeats it a moment later: this catches a read that stored an old result meanwhile, and changes made outside the API. */
export const cacheConsumer: Consumer = { name: 'cache', patterns: ['#'], handle: async (message) => { await drop(cacheName(message.workspaceId)); } };

async function load(ctx: Ctx, projectId?: string) {
  const now = today(ctx);
  const thisWeek = weekStart(now);
  const firstWeek = addDays(thisWeek, -7 * (WEEKS - 1));
  const [dueSoon, overdue, finishedThisWeek, finishedLastWeek, projectList, milestones, weeks, recent] = await Promise.all([
    tasks.count(ctx, { projectId, due: 'next7' }),
    tasks.count(ctx, { projectId, due: 'overdue' }),
    tasks.count(ctx, { projectId, completedFrom: thisWeek }),
    tasks.count(ctx, { projectId, completedFrom: addDays(thisWeek, -7), completedTo: addDays(thisWeek, -1) }),
    projects.list(ctx, { archived: 'false' }),
    projects.listMilestones(ctx, projectId),
    repo.weekly(db, ctx.workspace.id, projectId ?? null, ctx.workspace.timeZone, startOfDay(firstWeek, ctx.workspace.timeZone)),
    activity.list(ctx, { projectId, limit: 12 }),
  ]);
  const active = projectList.items.filter((p) => p.status === 'ACTIVE');
  return {
    generatedAt: ctx.now,
    counts: { dueSoon, overdue, activeProjects: active.length, finishedThisWeek, finishedLastWeek },
    weekStart: thisWeek,
    weekly: Array.from({ length: WEEKS }, (_, i) => {
      const week = addDays(firstWeek, 7 * i);
      const row = weeks.find((w) => w.week === week);
      return { weekStart: week, created: row?.created ?? 0, finished: row?.finished ?? 0 };
    }),
    projects: active.filter((p) => !projectId || p.id === projectId).map(({ id, key, name, status, taskCount, doneCount, overdueCount }) => ({ id, key, name, status, taskCount, doneCount, overdueCount })),
    milestones: milestones.items
      .flatMap((m) => (m.dueDate && !m.completedAt ? [{ id: m.id, name: m.name, projectKey: m.project.key, dueDate: m.dueDate, overdue: m.dueDate < now, taskCount: m.taskCount, doneCount: m.doneCount }] : []))
      .slice(0, 6),
    activity: recent.items,
  };
}
