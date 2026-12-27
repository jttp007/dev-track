import type { TaskStatus } from '@devtrack/shared';
import { Prisma, type Db } from '../../platform/db.ts';

const include = {
  project: { select: { id: true, key: true, name: true } },
  assignee: { select: { user: { select: { id: true, name: true } } } },
  milestone: { select: { id: true, name: true } },
  sprint: { select: { id: true, name: true, state: true } },
  _count: { select: { comments: { where: { deletedAt: null } } } },
} satisfies Prisma.TaskInclude;
export type TaskRow = Prisma.TaskGetPayload<{ include: typeof include }>;

export const find = (db: Db, workspaceId: string, id: string) => db.task.findFirst({ where: { workspaceId, id }, include });
export const findByKey = (db: Db, workspaceId: string, projectKey: string, number: number) => db.task.findFirst({ where: { workspaceId, number, project: { key: projectKey } }, include });
export const findMany = (db: Db, where: Prisma.TaskWhereInput, orderBy: Prisma.TaskOrderByWithRelationInput[], take: number) => db.task.findMany({ where, include, orderBy, take });
export const count = (db: Db, where: Prisma.TaskWhereInput) => db.task.count({ where });
export const countByStatus = (db: Db, where: Prisma.TaskWhereInput) => db.task.groupBy({ by: ['status'], where, _count: { _all: true } });
export const create = (db: Db, data: Prisma.TaskUncheckedCreateInput) => db.task.create({ data, select: { id: true } });
export const update = (db: Db, workspaceId: string, id: string, version: number, data: Prisma.TaskUncheckedUpdateManyInput) =>
  db.task.updateMany({ where: { workspaceId, id, version }, data: { ...data, version: { increment: 1 } } });
export const setSprint = (db: Db, workspaceId: string, ids: string[], sprintId: string | null, now: Date) =>
  db.task.updateMany({ where: { workspaceId, id: { in: ids } }, data: { sprintId, updatedAt: now } });
export const userNames = (db: Db, ids: string[]) => db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });

/** Serializes rank changes in one project, so two moves cannot compute the same position. */
export const lockBoard = (db: Db, projectId: string) => db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${projectId}, 0))`;
export const rankOf = (db: Db, projectId: string, status: TaskStatus, id: string) => db.task.findFirst({ where: { projectId, status, id }, select: { rank: true } });
export const lastRank = async (db: Db, projectId: string, status: TaskStatus) =>
  (await db.task.findFirst({ where: { projectId, status }, orderBy: { rank: 'desc' }, select: { rank: true } }))?.rank ?? null;
export const nextRank = async (db: Db, projectId: string, status: TaskStatus, after: string | null, exceptId: string) =>
  (await db.task.findFirst({ where: { projectId, status, NOT: { id: exceptId }, rank: after === null ? undefined : { gt: after } }, orderBy: { rank: 'asc' }, select: { rank: true } }))?.rank ?? null;

export const comments = (db: Db, workspaceId: string, taskId: string) =>
  db.comment.findMany({ where: { workspaceId, taskId }, include: { author: { select: { user: { select: { id: true, name: true } } } } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
export const findComment = (db: Db, workspaceId: string, id: string) =>
  db.comment.findFirst({ where: { workspaceId, id, deletedAt: null }, include: { author: { select: { user: { select: { id: true, name: true } } } } } });
export const createComment = (db: Db, data: Prisma.CommentUncheckedCreateInput) => db.comment.create({ data });
export const updateComment = (db: Db, id: string, data: Prisma.CommentUncheckedUpdateInput) => db.comment.update({ where: { id }, data });
