import type { z } from 'zod';
import type { CompleteSprint, CreateSprint, SprintQuery, UpdateSprint } from '@devtrack/shared';
import type { Ctx } from '../../platform/context.ts';
import { db, fromDay, isUniqueViolation, toDay, transaction, type Tx } from '../../platform/db.ts';
import { invalidField, invalidTransition, notFound, versionConflict } from '../../platform/errors.ts';
import { diff } from '../activity/diff.ts';
import * as activity from '../activity/service.ts';
import { requireOpenProject } from '../projects/service.ts';
import * as tasks from '../tasks/service.ts';
import * as repo from './repository.ts';

type Row = NonNullable<Awaited<ReturnType<typeof repo.find>>>;
const toDto = (s: Row, totals: repo.Totals[]) => {
  const t = totals.find((x) => x.sprint_id === s.id);
  return {
    id: s.id, project: s.project, name: s.name, goal: s.goal, startsOn: toDay(s.startsOn)!, endsOn: toDay(s.endsOn)!, state: s.state, startedAt: s.startedAt, completedAt: s.completedAt,
    version: s.version, taskCount: t?.tasks ?? 0, doneCount: t?.done ?? 0, points: t?.points ?? 0, donePoints: t?.done_points ?? 0,
  };
};
const entity = (s: { id: string; name: string }) => ({ type: 'sprint', id: s.id, label: s.name });

export async function list(ctx: Ctx, query: z.output<typeof SprintQuery>) {
  const [rows, totals] = await Promise.all([repo.list(db, ctx.workspace.id, query), repo.totals(db, ctx.workspace.id)]);
  return { items: rows.map((s) => toDto(s, totals)) };
}

export async function get(ctx: Ctx, id: string) {
  const [row, totals, items] = await Promise.all([repo.find(db, ctx.workspace.id, id), repo.totals(db, ctx.workspace.id), repo.items(db, ctx.workspace.id, id)]);
  if (!row) throw notFound('Sprint');
  const byId = new Map((await tasks.getMany(ctx, [...new Set(items.map((m) => m.taskId))])).map((t) => [t.id, t]));
  return {
    ...toDto(row, totals),
    items: items.map((m) => ({ task: byId.get(m.taskId)!, origin: m.origin, outcome: m.outcome, pointsAtEntry: m.pointsAtEntry, pointsAtExit: m.pointsAtExit })),
  };
}

export async function velocity(ctx: Ctx, projectId: string) {
  const rows = await repo.velocity(db, ctx.workspace.id, projectId);
  return { items: rows.reverse().map((s) => ({ sprintId: s.id, name: s.name, completedAt: s.completed_at, plannedPoints: s.planned, completedPoints: s.completed })) };
}

/** Everyone with a task that was in the sprint. */
export const peopleIn = async (workspaceId: string, sprintId: string) => [...new Set((await repo.assignees(db, workspaceId, sprintId)).flatMap((m) => m.task.assigneeId ?? []))];

export async function create(ctx: Ctx, input: z.output<typeof CreateSprint>) {
  const id = await transaction(async (tx) => {
    await requireOpenProject(tx, ctx, input.projectId);
    const sprint = await repo.create(tx, { workspaceId: ctx.workspace.id, ...input, startsOn: fromDay(input.startsOn), endsOn: fromDay(input.endsOn), createdAt: ctx.now, updatedAt: ctx.now });
    await activity.record(tx, ctx, { type: 'sprint.created', entity: entity(sprint), projectId: input.projectId, data: { startsOn: input.startsOn, endsOn: input.endsOn } });
    return sprint.id;
  });
  return get(ctx, id);
}

async function requireSprint(tx: Tx, ctx: Ctx, id: string) {
  const sprint = await repo.find(tx, ctx.workspace.id, id);
  if (!sprint) throw notFound('Sprint');
  await requireOpenProject(tx, ctx, sprint.projectId);
  return sprint;
}

export async function update(ctx: Ctx, id: string, { version, ...input }: z.output<typeof UpdateSprint>) {
  await transaction(async (tx) => {
    const before = await requireSprint(tx, ctx, id);
    if (before.state === 'COMPLETED') throw invalidTransition('A completed sprint cannot be changed');
    const days = { startsOn: toDay(before.startsOn)!, endsOn: toDay(before.endsOn)! };
    if ((input.endsOn ?? days.endsOn) < (input.startsOn ?? days.startsOn)) throw invalidField('endsOn', 'The end must not be before the start');
    const changes = diff({ ...before, ...days }, input);
    const data = { ...input, startsOn: input.startsOn && fromDay(input.startsOn), endsOn: input.endsOn && fromDay(input.endsOn) };
    if (!(await repo.update(tx, ctx.workspace.id, id, version, { ...data, updatedAt: ctx.now })).count) throw versionConflict();
    if (Object.keys(changes).length) await activity.record(tx, ctx, { type: 'sprint.updated', entity: entity({ id, name: input.name ?? before.name }), projectId: before.projectId, data: { changes } });
  });
  return get(ctx, id);
}

export async function start(ctx: Ctx, id: string, version: number) {
  try {
    await transaction(async (tx) => {
      const sprint = await requireSprint(tx, ctx, id);
      if (sprint.state !== 'PLANNED') throw invalidTransition('Only a planned sprint can be started');
      const active = await repo.activeIn(tx, sprint.projectId);
      if (active) throw alreadyActive(active.name);
      if (!(await repo.update(tx, ctx.workspace.id, id, version, { state: 'ACTIVE', startedAt: ctx.now, updatedAt: ctx.now })).count) throw versionConflict();
      const count = await repo.setOrigins(tx, ctx.workspace.id, id, ctx.now);
      await activity.record(tx, ctx, { type: 'sprint.started', entity: entity(sprint), projectId: sprint.projectId, data: { tasks: count } });
    });
  } catch (error) {
    // Two people started different sprints at once; the partial unique index let one through.
    if (isUniqueViolation(error)) throw alreadyActive('another sprint');
    throw error;
  }
  return get(ctx, id);
}
const alreadyActive = (name: string) => invalidTransition(`Complete ${name} first. A project has one active sprint at a time`);

export async function complete(ctx: Ctx, id: string, { moveOpenTasksTo, version }: z.output<typeof CompleteSprint>) {
  await transaction(async (tx) => {
    const sprint = await requireSprint(tx, ctx, id);
    if (sprint.state !== 'ACTIVE') throw invalidTransition('Only an active sprint can be completed');
    const target = moveOpenTasksTo ? await repo.find(tx, ctx.workspace.id, moveOpenTasksTo) : null;
    if (moveOpenTasksTo && (!target || target.projectId !== sprint.projectId || target.state !== 'PLANNED')) throw invalidField('moveOpenTasksTo', 'Choose a planned sprint of this project');
    if (!(await repo.update(tx, ctx.workspace.id, id, version, { state: 'COMPLETED', completedAt: ctx.now, updatedAt: ctx.now })).count) throw versionConflict();

    const memberships = await repo.openMemberships(tx, ctx.workspace.id, id);
    const outcomes = memberships.map(({ id: membershipId, task }) => ({ membershipId, task, outcome: task.status === 'DONE' ? 'COMPLETED' : task.status === 'CANCELED' ? 'DROPPED' : 'SPILLED' } as const));
    for (const { membershipId, task, outcome } of outcomes) await repo.closeMembership(tx, membershipId, ctx.now, outcome, task.estimate);
    const spilled = outcomes.filter((o) => o.outcome === 'SPILLED').map((o) => o.task.id);
    await tasks.leaveSprint(tx, ctx, outcomes.map((o) => o.task.id), spilled, { id, name: sprint.name }, target && { id: target.id, name: target.name });
    const count = (outcome: string) => outcomes.filter((o) => o.outcome === outcome).length;
    await activity.record(tx, ctx, {
      type: 'sprint.completed', entity: entity(sprint), projectId: sprint.projectId,
      data: { completed: count('COMPLETED'), spilled: spilled.length, dropped: count('DROPPED'), movedTo: target && { id: target.id, name: target.name } },
    });
  });
  return get(ctx, id);
}

export async function archive(ctx: Ctx, id: string) {
  await transaction(async (tx) => {
    const sprint = await requireSprint(tx, ctx, id);
    if (sprint.state !== 'PLANNED') throw invalidTransition('Only a planned sprint can be removed. Started sprints are part of the history');
    if ((await repo.openMemberships(tx, ctx.workspace.id, id)).length) throw invalidTransition('This sprint still has tasks. Move them first');
    await repo.update(tx, ctx.workspace.id, id, sprint.version, { archivedAt: ctx.now, updatedAt: ctx.now });
    await activity.record(tx, ctx, { type: 'sprint.archived', entity: entity(sprint), projectId: sprint.projectId });
  });
}
