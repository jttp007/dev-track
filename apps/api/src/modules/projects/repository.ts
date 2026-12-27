import type { ProjectStatus } from '@devtrack/shared';
import { Prisma, type Db } from '../../platform/db.ts';

const team = { team: { select: { id: true, name: true } } } satisfies Prisma.ProjectInclude;

export const list = (db: Db, workspaceId: string, filter: { status?: ProjectStatus[]; teamId?: string; archived: boolean; ids?: string[] }) =>
  db.project.findMany({
    where: { workspaceId, id: filter.ids && { in: filter.ids }, status: filter.status && { in: filter.status }, teamId: filter.teamId, archivedAt: filter.archived ? { not: null } : null },
    include: team, orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });
export const find = (db: Db, workspaceId: string, id: string) => db.project.findFirst({ where: { workspaceId, id }, include: team });
export const create = (db: Db, data: Prisma.ProjectUncheckedCreateInput) => db.project.create({ data });
export const update = (db: Db, workspaceId: string, id: string, version: number, data: Prisma.ProjectUncheckedUpdateManyInput) =>
  db.project.updateMany({ where: { workspaceId, id, version }, data: { ...data, version: { increment: 1 } } });
/** Takes the next task number. The row lock makes two simultaneous creations wait for each other. */
export const takeTaskNumber = async (db: Db, id: string) =>
  (await db.project.update({ where: { id }, data: { nextTaskNumber: { increment: 1 } }, select: { nextTaskNumber: true } })).nextTaskNumber - 1;

export interface Counts { id: string; tasks: number; done: number; overdue: number }
export const projectCounts = (db: Db, workspaceId: string, today: string) =>
  db.$queryRaw<Counts[]>`
    SELECT project_id AS id, count(*)::int AS tasks, count(*) FILTER (WHERE status = 'DONE')::int AS done,
           count(*) FILTER (WHERE status <> 'DONE' AND due_date < ${today}::date)::int AS overdue
    FROM tasks WHERE workspace_id = ${workspaceId}::uuid AND archived_at IS NULL AND status <> 'CANCELED'
    GROUP BY project_id`;
export const milestoneCounts = (db: Db, workspaceId: string) =>
  db.$queryRaw<Counts[]>`
    SELECT milestone_id AS id, count(*)::int AS tasks, count(*) FILTER (WHERE status = 'DONE')::int AS done, 0 AS overdue
    FROM tasks WHERE workspace_id = ${workspaceId}::uuid AND archived_at IS NULL AND status <> 'CANCELED' AND milestone_id IS NOT NULL
    GROUP BY milestone_id`;

const project = { project: { select: { id: true, key: true, name: true, archivedAt: true } } } satisfies Prisma.MilestoneInclude;
export const milestones = (db: Db, workspaceId: string, projectId?: string) =>
  db.milestone.findMany({
    where: { workspaceId, projectId, archivedAt: null, project: { archivedAt: null } }, include: project,
    orderBy: [{ completedAt: { sort: 'desc', nulls: 'first' } }, { dueDate: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
  });
export const findMilestone = (db: Db, workspaceId: string, id: string) => db.milestone.findFirst({ where: { workspaceId, id, archivedAt: null }, include: project });
export const createMilestone = (db: Db, data: Prisma.MilestoneUncheckedCreateInput) => db.milestone.create({ data });
export const updateMilestone = (db: Db, workspaceId: string, id: string, version: number, data: Prisma.MilestoneUncheckedUpdateManyInput) =>
  db.milestone.updateMany({ where: { workspaceId, id, version }, data: { ...data, version: { increment: 1 } } });
