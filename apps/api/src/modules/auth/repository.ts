import type { Db, Prisma } from '../../platform/db.ts';

export const findUserByEmail = (db: Db, email: string) => db.user.findUnique({ where: { email } });
export const findUser = (db: Db, id: string) => db.user.findUniqueOrThrow({ where: { id } });
export const createUser = (db: Db, data: Prisma.UserUncheckedCreateInput) => db.user.create({ data });
export const updateUser = (db: Db, id: string, data: Prisma.UserUncheckedUpdateInput) => db.user.update({ where: { id }, data });

export const createSession = (db: Db, data: Prisma.SessionUncheckedCreateInput) => db.session.create({ data });
export const findSession = (db: Db, tokenHash: string) =>
  db.session.findUnique({ where: { tokenHash }, include: { user: { select: { id: true, name: true, email: true, deactivatedAt: true } } } });
export const touchSession = (db: Db, id: string, now: Date) => db.session.updateMany({ where: { id }, data: { lastSeenAt: now } });
export const deleteSession = (db: Db, id: string) => db.session.deleteMany({ where: { id } });
export const deleteOtherSessions = (db: Db, userId: string, keepId: string) => db.session.deleteMany({ where: { userId, NOT: { id: keepId } } });
export const deleteExpiredSessions = (db: Db, userId: string, now: Date) => db.session.deleteMany({ where: { userId, expiresAt: { lt: now } } });
