import { Prisma, type Db } from '../../platform/db.ts';

export const insert = (db: Db, data: Prisma.ActivityEventUncheckedCreateInput) => db.activityEvent.create({ data });
export const addToOutbox = (db: Db, eventId: string) => db.outboxMessage.create({ data: { eventId } });
export const deletePublished = (db: Db, before: Date) => db.outboxMessage.deleteMany({ where: { publishedAt: { lt: before } } });

export const list = (db: Db, workspaceId: string, where: Prisma.ActivityEventWhereInput, take: number) =>
  db.activityEvent.findMany({
    where: { ...where, workspaceId },
    orderBy: { seq: 'desc' },
    take,
  });

export const ofEntity = (db: Db, workspaceId: string, entityId: string, take: number) => db.activityEvent.findMany({ where: { workspaceId, entityId }, orderBy: { seq: 'asc' }, take });

export const userNames = (db: Db, ids: string[]) => db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
export const projectRefs = (db: Db, workspaceId: string, ids: string[]) =>
  db.project.findMany({ where: { workspaceId, id: { in: ids } }, select: { id: true, key: true, name: true } });
