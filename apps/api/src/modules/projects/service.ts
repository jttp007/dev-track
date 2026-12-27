import type { z } from 'zod';
import type { CreateMilestone, CreateProject, ProjectQuery, UpdateMilestone, UpdateProject } from '@devtrack/shared';
import { today, type Ctx } from '../../platform/context.ts';
import { db, fromDayOrNull, isUniqueViolation, toDay, transaction, type Db } from '../../platform/db.ts';
import { invalidField, invalidTransition, notFound, versionConflict } from '../../platform/errors.ts';
import * as activity from '../activity/service.ts';
import { requireTeam } from '../teams/service.ts';
import { diff } from '../activity/diff.ts';
import * as repo from './repository.ts';

type Row = NonNullable<Awaited<ReturnType<typeof repo.find>>>;
const none = { tasks: 0, done: 0, overdue: 0 };

const toDto = (p: Row, counts: repo.Counts[]) => {
  const c = counts.find((x) => x.id === p.id) ?? none;
  return {
    id: p.id, key: p.key, name: p.name, description: p.description, status: p.status, team: p.team, startDate: toDay(p.startDate), targetDate: toDay(p.targetDate),
    archivedAt: p.archivedAt, version: p.version, taskCount: c.tasks, doneCount: c.done, overdueCount: c.overdue,
  };
};

export async function list(ctx: Ctx, query: z.output<typeof ProjectQuery>) {
  const [rows, counts] = await Promise.all([
    repo.list(db, ctx.workspace.id, { ...query, archived: query.archived === 'true' }), repo.projectCounts(db, ctx.workspace.id, today(ctx)),
  ]);
  return { items: rows.map((p) => toDto(p, counts)) };
}

export async function get(ctx: Ctx, id: string) {
  const [row, counts] = await Promise.all([repo.find(db, ctx.workspace.id, id), repo.projectCounts(db, ctx.workspace.id, today(ctx))]);
  if (!row) throw notFound('Project');
  return toDto(row, counts);
}

/** Archived projects are read-only, so every change to their content starts here. */
export async function requireOpenProject(tx: Db, ctx: Ctx, id: string) {
  const project = await repo.find(tx, ctx.workspace.id, id);
  if (!project) throw notFound('Project');
  if (project.archivedAt) throw invalidTransition('This project is archived and cannot be changed');
  return project;
}
export const takeTaskNumber = repo.takeTaskNumber;

const entity = (p: { id: string; name: string }) => ({ type: 'project', id: p.id, label: p.name });

export async function create(ctx: Ctx, input: z.output<typeof CreateProject>) {
  try {
    const id = await transaction(async (tx) => {
      if (input.teamId) await requireTeam(tx, ctx, input.teamId);
      const project = await repo.create(tx, {
        workspaceId: ctx.workspace.id, ...input, startDate: fromDayOrNull(input.startDate), targetDate: fromDayOrNull(input.targetDate), createdAt: ctx.now, updatedAt: ctx.now,
      });
      await activity.record(tx, ctx, { type: 'project.created', entity: entity(project), projectId: project.id, data: { key: project.key } });
      return project.id;
    });
    return await get(ctx, id);
  } catch (error) {
    if (isUniqueViolation(error)) throw invalidField('key', 'Another project already uses this key');
    throw error;
  }
}

export async function update(ctx: Ctx, id: string, { version, ...input }: z.output<typeof UpdateProject>) {
  await transaction(async (tx) => {
    const before = await requireOpenProject(tx, ctx, id);
    if (input.teamId) await requireTeam(tx, ctx, input.teamId);
    const dates = { startDate: input.startDate === undefined ? toDay(before.startDate) : input.startDate, targetDate: input.targetDate === undefined ? toDay(before.targetDate) : input.targetDate };
    if (dates.startDate && dates.targetDate && dates.targetDate < dates.startDate) throw invalidField('targetDate', 'The target date must not be before the start date');
    const changes = diff({ ...before, startDate: toDay(before.startDate), targetDate: toDay(before.targetDate) }, input);
    const data = { ...input, startDate: input.startDate === undefined ? undefined : fromDayOrNull(input.startDate), targetDate: input.targetDate === undefined ? undefined : fromDayOrNull(input.targetDate) };
    if (!(await repo.update(tx, ctx.workspace.id, id, version, { ...data, updatedAt: ctx.now })).count) throw versionConflict();
    if (Object.keys(changes).length) await activity.record(tx, ctx, { type: 'project.updated', entity: entity({ id, name: input.name ?? before.name }), projectId: id, data: { changes } });
  });
  return get(ctx, id);
}

export async function archive(ctx: Ctx, id: string) {
  await transaction(async (tx) => {
    const project = await requireOpenProject(tx, ctx, id);
    await repo.update(tx, ctx.workspace.id, id, project.version, { archivedAt: ctx.now, updatedAt: ctx.now });
    await activity.record(tx, ctx, { type: 'project.archived', entity: entity(project), projectId: id });
  });
}

// Milestones

type MilestoneRow = NonNullable<Awaited<ReturnType<typeof repo.findMilestone>>>;
const milestoneDto = (m: MilestoneRow, counts: repo.Counts[]) => {
  const c = counts.find((x) => x.id === m.id) ?? none;
  const { archivedAt: _, ...project } = m.project;
  return { id: m.id, project, name: m.name, description: m.description, dueDate: toDay(m.dueDate), completedAt: m.completedAt, version: m.version, taskCount: c.tasks, doneCount: c.done };
};
const milestoneEntity = (m: { id: string; name: string }) => ({ type: 'milestone', id: m.id, label: m.name });

export async function listMilestones(ctx: Ctx, projectId?: string) {
  const [rows, counts] = await Promise.all([repo.milestones(db, ctx.workspace.id, projectId), repo.milestoneCounts(db, ctx.workspace.id)]);
  return { items: rows.map((m) => milestoneDto(m, counts)) };
}

async function getMilestone(ctx: Ctx, id: string) {
  const [row, counts] = await Promise.all([repo.findMilestone(db, ctx.workspace.id, id), repo.milestoneCounts(db, ctx.workspace.id)]);
  if (!row) throw notFound('Milestone');
  return milestoneDto(row, counts);
}

export async function createMilestone(ctx: Ctx, input: z.output<typeof CreateMilestone>) {
  const id = await transaction(async (tx) => {
    await requireOpenProject(tx, ctx, input.projectId);
    const milestone = await repo.createMilestone(tx, { workspaceId: ctx.workspace.id, ...input, dueDate: fromDayOrNull(input.dueDate), createdAt: ctx.now, updatedAt: ctx.now });
    await activity.record(tx, ctx, { type: 'milestone.created', entity: milestoneEntity(milestone), projectId: input.projectId, data: { dueDate: input.dueDate } });
    return milestone.id;
  });
  return getMilestone(ctx, id);
}

/** A milestone that tasks may be linked to, in the same project. */
export async function requireMilestone(tx: Db, ctx: Ctx, projectId: string, id: string) {
  const milestone = await repo.findMilestone(tx, ctx.workspace.id, id);
  if (!milestone || milestone.projectId !== projectId) throw invalidField('milestoneId', 'Choose a milestone of this project');
  return milestone;
}

export async function updateMilestone(ctx: Ctx, id: string, { version, completed, ...input }: z.output<typeof UpdateMilestone>) {
  await transaction(async (tx) => {
    const before = await repo.findMilestone(tx, ctx.workspace.id, id);
    if (!before) throw notFound('Milestone');
    await requireOpenProject(tx, ctx, before.projectId);
    const changes = diff({ ...before, dueDate: toDay(before.dueDate) }, input);
    const toggled = completed !== undefined && completed !== Boolean(before.completedAt);
    const { count } = await repo.updateMilestone(tx, ctx.workspace.id, id, version, {
      ...input, dueDate: input.dueDate === undefined ? undefined : fromDayOrNull(input.dueDate), completedAt: toggled ? (completed ? ctx.now : null) : undefined, updatedAt: ctx.now,
    });
    if (!count) throw versionConflict();
    const event = { entity: milestoneEntity({ id, name: input.name ?? before.name }), projectId: before.projectId };
    if (Object.keys(changes).length) await activity.record(tx, ctx, { type: 'milestone.updated', ...event, data: { changes } });
    if (toggled) await activity.record(tx, ctx, { type: completed ? 'milestone.completed' : 'milestone.reopened', ...event });
  });
  return getMilestone(ctx, id);
}

export async function archiveMilestone(ctx: Ctx, id: string) {
  await transaction(async (tx) => {
    const milestone = await repo.findMilestone(tx, ctx.workspace.id, id);
    if (!milestone) throw notFound('Milestone');
    const counts = (await repo.milestoneCounts(tx, ctx.workspace.id)).find((c) => c.id === id);
    if (counts?.tasks) throw invalidTransition('This milestone still has tasks. Move them first');
    await repo.updateMilestone(tx, ctx.workspace.id, id, milestone.version, { archivedAt: ctx.now, updatedAt: ctx.now });
    await activity.record(tx, ctx, { type: 'milestone.archived', entity: milestoneEntity(milestone), projectId: milestone.projectId });
  });
}
