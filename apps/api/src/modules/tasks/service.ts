import { generateKeyBetween } from 'fractional-indexing';
import type { z } from 'zod';
import { openStatuses, TaskStatus, type BoardQuery, type CreateTask, type MoveTask, type TaskFilter, type TaskQuery, type UpdateTask } from '@devtrack/shared';
import { actingUser, today, type Ctx } from '../../platform/context.ts';
import { decodeCursor, encodeCursor, scopeOf } from '../../platform/cursor.ts';
import { db, fromDayOrNull, toDay, transaction, type Db, type Prisma, type Tx } from '../../platform/db.ts';
import { invalidTransition, notFound, versionConflict } from '../../platform/errors.ts';
import { diff } from '../activity/diff.ts';
import * as activity from '../activity/service.ts';
import { requireMilestone, requireOpenProject, takeTaskNumber } from '../projects/service.ts';
import * as sprints from '../sprints/membership.ts';
import { requireMember } from '../workspaces/service.ts';
import { taskWhere } from './filter.ts';
import * as repo from './repository.ts';

const isOpen = (status: TaskStatus) => (openStatuses as readonly TaskStatus[]).includes(status);
const keyOf = (t: { number: number; project: { key: string } }) => `${t.project.key}-${t.number}`;
const entity = (t: { id: string; number: number; project: { key: string } }) => ({ type: 'task', id: t.id, label: keyOf(t) });

async function toDtos(ctx: Ctx, rows: repo.TaskRow[]) {
  const names = new Map((await repo.userNames(db, [...new Set(rows.map((t) => t.createdById))])).map((u) => [u.id, u.name]));
  const now = today(ctx);
  return rows.map((t) => {
    const dueDate = toDay(t.dueDate);
    return {
      id: t.id, key: keyOf(t), number: t.number, title: t.title, description: t.description, type: t.type, status: t.status, priority: t.priority, estimate: t.estimate,
      project: t.project, assignee: t.assignee?.user ?? null, milestone: t.milestone, sprint: t.sprint,
      dueDate, overdue: dueDate !== null && dueDate < now && isOpen(t.status),
      completedAt: t.completedAt, archivedAt: t.archivedAt, createdAt: t.createdAt, updatedAt: t.updatedAt,
      createdBy: { id: t.createdById, name: names.get(t.createdById) ?? '' }, commentCount: t._count.comments, version: t.version,
    };
  });
}

/** Accepts the ID or the readable key, such as DEV-42. */
export async function get(ctx: Ctx, idOrKey: string) {
  const key = /^([A-Z][A-Z0-9]*)-(\d{1,9})$/i.exec(idOrKey);
  const row = key ? await repo.findByKey(db, ctx.workspace.id, key[1]!.toUpperCase(), Number(key[2])) : await repo.find(db, ctx.workspace.id, idOrKey);
  if (!row) throw notFound('Task');
  return (await toDtos(ctx, [row]))[0]!;
}

export const getMany = async (ctx: Ctx, ids: string[]) =>
  toDtos(ctx, await repo.findMany(db, { workspaceId: ctx.workspace.id, id: { in: ids } }, [{ rank: 'asc' }, { id: 'asc' }], ids.length));
export const count = (ctx: Ctx, filter: Partial<TaskFilter>) => repo.count(db, taskWhere(ctx, filter));

export async function list(ctx: Ctx, query: z.output<typeof TaskQuery>) {
  const { cursor, limit, sort, ...filter } = query;
  const scope = scopeOf([ctx.workspace.id, actingUser(ctx), sort, filter]);
  const where = taskWhere(ctx, filter);
  const field = sort.replace('-', '') as 'updatedAt' | 'createdAt' | 'dueDate';
  const direction = sort.startsWith('-') ? 'desc' : 'asc';
  const after = cursor ? afterPosition(field, direction, decodeCursor(scope, cursor)) : {};
  const [rows, total] = await Promise.all([
    repo.findMany(db, { AND: [where, after] }, [field === 'dueDate' ? { dueDate: { sort: direction, nulls: 'last' } } : { [field]: direction }, { id: direction }], limit + 1),
    repo.count(db, where),
  ]);
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return {
    items: await toDtos(ctx, items),
    total,
    nextCursor: last && rows.length > limit ? encodeCursor(scope, [last[field]?.toISOString() ?? null, last.id]) : null,
  };
}

/** Rows strictly after a position in the sort order. Rows without a date come last. */
function afterPosition(field: 'updatedAt' | 'createdAt' | 'dueDate', direction: 'asc' | 'desc', [value, id]: (string | null)[]): Prisma.TaskWhereInput {
  const beyond = (v: string | Date) => (direction === 'asc' ? { gt: v } : { lt: v });
  const sameValue = { id: beyond(id!) as { gt: string } };
  if (value == null) return { [field]: null, ...sameValue };
  const at = new Date(value);
  return { OR: [{ [field]: beyond(at) }, { [field]: at, ...sameValue }, ...(field === 'dueDate' ? [{ dueDate: null }] : [])] };
}

export async function board(ctx: Ctx, { perColumn, ...filter }: z.output<typeof BoardQuery>) {
  const where = taskWhere(ctx, filter);
  const [totals, ...columns] = await Promise.all([
    repo.countByStatus(db, where),
    ...TaskStatus.options.map((status) => repo.findMany(db, { AND: [where, { status }] }, [{ rank: 'asc' }, { id: 'asc' }], perColumn)),
  ]);
  const tasks = await Promise.all(columns.map((rows) => toDtos(ctx, rows)));
  return { columns: TaskStatus.options.map((status, i) => ({ status, total: totals.find((t) => t.status === status)?._count._all ?? 0, tasks: tasks[i]! })) };
}

async function rankAtEnd(tx: Tx, projectId: string, status: TaskStatus) {
  await repo.lockBoard(tx, projectId);
  return generateKeyBetween(await repo.lastRank(tx, projectId, status), null);
}

export async function create(ctx: Ctx, input: z.output<typeof CreateTask>) {
  const id = await transaction(async (tx) => {
    const project = await requireOpenProject(tx, ctx, input.projectId);
    const assignee = input.assigneeId ? await requireMember(tx, ctx, input.assigneeId, 'assigneeId') : null;
    if (input.milestoneId) await requireMilestone(tx, ctx, project.id, input.milestoneId);
    const { sprintId, ...fields } = input;
    const number = await takeTaskNumber(tx, project.id);
    const { id } = await repo.create(tx, {
      workspaceId: ctx.workspace.id, ...fields, dueDate: fromDayOrNull(input.dueDate), number, rank: await rankAtEnd(tx, project.id, input.status),
      completedAt: input.status === 'DONE' ? ctx.now : null, createdById: actingUser(ctx), createdAt: ctx.now, updatedAt: ctx.now,
    });
    const task = (await repo.find(tx, ctx.workspace.id, id))!;
    await activity.record(tx, ctx, {
      type: 'task.created', entity: entity(task), projectId: project.id,
      data: { title: task.title, type: task.type, status: task.status, priority: task.priority, assignee: assignee && { id: assignee.id, name: assignee.name } },
    });
    if (sprintId) await changeSprint(tx, ctx, task, sprintId);
    return id;
  });
  return get(ctx, id);
}

async function requireEditable(tx: Db, ctx: Ctx, id: string, version?: number) {
  const task = await repo.find(tx, ctx.workspace.id, id);
  if (!task) throw notFound('Task');
  await requireOpenProject(tx, ctx, task.projectId);
  if (task.archivedAt) throw invalidTransition('This task is archived and cannot be changed');
  if (version !== undefined && task.version !== version) throw versionConflict();
  return task;
}

/** What a status change does to the row, whichever way it was requested. */
const statusFields = (ctx: Ctx, from: { status: TaskStatus; completedAt: Date | null }, to: TaskStatus) =>
  ({ status: to, completedAt: to === 'DONE' ? (from.status === 'DONE' ? from.completedAt : ctx.now) : null });

export async function update(ctx: Ctx, id: string, { version, status, sprintId, ...input }: UpdateTask) {
  await transaction(async (tx) => {
    const before = await requireEditable(tx, ctx, id, version);
    const assignee = input.assigneeId ? await requireMember(tx, ctx, input.assigneeId, 'assigneeId') : null;
    const milestone = input.milestoneId ? await requireMilestone(tx, ctx, before.projectId, input.milestoneId) : null;
    const moved = status !== undefined && status !== before.status;
    const { count } = await repo.update(tx, ctx.workspace.id, id, version, {
      ...input, dueDate: input.dueDate === undefined ? undefined : fromDayOrNull(input.dueDate),
      ...(moved ? { ...statusFields(ctx, before, status), rank: await rankAtEnd(tx, before.projectId, status) } : {}), updatedAt: ctx.now,
    });
    if (!count) throw versionConflict();

    const event = { entity: entity(before), projectId: before.projectId };
    const { assigneeId, milestoneId, ...plain } = input;
    const changes = diff({ ...before, dueDate: toDay(before.dueDate) }, plain);
    if (Object.keys(changes).length) await activity.record(tx, ctx, { type: 'task.updated', ...event, data: { changes } });
    if (moved) await activity.record(tx, ctx, { type: 'task.status_changed', ...event, data: { from: before.status, to: status } });
    if (assigneeId !== undefined && assigneeId !== before.assigneeId) {
      await activity.record(tx, ctx, { type: 'task.assignee_changed', ...event, data: { from: before.assignee?.user ?? null, to: assignee && { id: assignee.id, name: assignee.name } } });
    }
    if (milestoneId !== undefined && milestoneId !== before.milestoneId) {
      await activity.record(tx, ctx, { type: 'task.milestone_changed', ...event, data: { from: before.milestone, to: milestone && { id: milestone.id, name: milestone.name } } });
    }
    if (sprintId !== undefined && sprintId !== before.sprintId) {
      await changeSprint(tx, ctx, { ...before, status: status ?? before.status, estimate: input.estimate === undefined ? before.estimate : input.estimate }, sprintId);
    }
  });
  return get(ctx, id);
}

export async function move(ctx: Ctx, id: string, { status, afterTaskId, version }: MoveTask) {
  await transaction(async (tx) => {
    const before = await requireEditable(tx, ctx, id, version);
    await repo.lockBoard(tx, before.projectId);
    let rank: string;
    if (afterTaskId === null) {
      rank = generateKeyBetween(null, await repo.nextRank(tx, before.projectId, status, null, id));
    } else {
      // The card above may have moved away meanwhile; then the end of the column is the honest place.
      const above = afterTaskId === id ? null : await repo.rankOf(tx, before.projectId, status, afterTaskId);
      rank = above
        ? generateKeyBetween(above.rank, await repo.nextRank(tx, before.projectId, status, above.rank, id))
        : generateKeyBetween(await repo.lastRank(tx, before.projectId, status), null);
    }
    if (!(await repo.update(tx, ctx.workspace.id, id, version, { ...statusFields(ctx, before, status), rank, updatedAt: ctx.now })).count) throw versionConflict();
    if (status !== before.status) {
      await activity.record(tx, ctx, { type: 'task.status_changed', entity: entity(before), projectId: before.projectId, data: { from: before.status, to: status } });
    }
  });
  return get(ctx, id);
}

/** Moves a task between sprints: the membership history, the current pointer and the event, together. */
async function changeSprint(tx: Tx, ctx: Ctx, task: Pick<repo.TaskRow, 'id' | 'number' | 'project' | 'projectId' | 'sprint' | 'status' | 'estimate'>, sprintId: string | null) {
  const to = await sprints.moveMembership(tx, ctx, task, sprintId);
  await repo.setSprint(tx, ctx.workspace.id, [task.id], sprintId, ctx.now);
  await activity.record(tx, ctx, {
    type: 'task.sprint_changed', entity: entity(task), projectId: task.projectId,
    data: { from: task.sprint && { id: task.sprint.id, name: task.sprint.name }, to: to && { id: to.id, name: to.name } },
  });
}

/** After a sprint closes, its memberships are already closed: every task leaves it, and unfinished ones go where the user chose. */
export async function leaveSprint(tx: Tx, ctx: Ctx, taskIds: string[], spilledIds: string[], from: { id: string; name: string }, to: { id: string; name: string } | null) {
  await repo.setSprint(tx, ctx.workspace.id, taskIds, null, ctx.now);
  for (const id of spilledIds) {
    const task = (await repo.find(tx, ctx.workspace.id, id))!;
    if (to) {
      await sprints.moveMembership(tx, ctx, task, to.id);
      await repo.setSprint(tx, ctx.workspace.id, [id], to.id, ctx.now);
    }
    await activity.record(tx, ctx, { type: 'task.sprint_changed', entity: entity(task), projectId: task.projectId, data: { from, to, sprintCompleted: true } });
  }
}

export async function archive(ctx: Ctx, id: string) {
  await transaction(async (tx) => {
    const task = await requireEditable(tx, ctx, id);
    if (task.sprintId) await changeSprint(tx, ctx, task, null);
    await repo.update(tx, ctx.workspace.id, id, task.version, { archivedAt: ctx.now, updatedAt: ctx.now });
    await activity.record(tx, ctx, { type: 'task.archived', entity: entity(task), projectId: task.projectId });
  });
}
