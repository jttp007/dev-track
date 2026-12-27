import type { ReportStatus } from '@devtrack/shared';
import type { Db, Prisma } from '../../platform/db.ts';

export const create = (db: Db, data: Prisma.ReportUncheckedCreateInput) => db.report.create({ data });
const row = { id: true, projectId: true, status: true, fromDate: true, toDate: true, requestedById: true, createdAt: true, finishedAt: true } as const;
export const list = (db: Db, workspaceId: string, projectId: string) => db.report.findMany({ where: { workspaceId, projectId }, select: row, orderBy: { id: 'desc' }, take: 50 });
export const find = (db: Db, workspaceId: string, id: string) => db.report.findFirst({ where: { workspaceId, id }, include: { project: { select: { key: true } } } });
export const forJob = (db: Db, id: string) => db.report.findUnique({ where: { id }, include: { project: { select: { id: true, key: true, name: true, workspace: { select: { id: true, slug: true, timeZone: true } } } } } });
/** Changes nothing once the report is ready, so a repeated job cannot finish it twice. */
export const update = (db: Db, id: string, data: Prisma.ReportUpdateManyMutationInput & { status: ReportStatus }) => db.report.updateMany({ where: { id, status: { not: 'READY' } }, data });
export const userNames = (db: Db, ids: string[]) => db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
export const tasks = (db: Db, workspaceId: string, projectId: string) =>
  db.task.findMany({
    where: { workspaceId, projectId, archivedAt: null }, orderBy: { number: 'asc' },
    select: { number: true, title: true, type: true, status: true, priority: true, estimate: true, dueDate: true, createdAt: true, completedAt: true, assignee: { select: { user: { select: { name: true } } } } },
  });
