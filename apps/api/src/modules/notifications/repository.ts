import type { Db, Prisma } from '../../platform/db.ts';

export const recipients = (db: Db, workspaceId: string, userIds: string[]) =>
  db.workspaceMember.findMany({ where: { workspaceId, userId: { in: userIds }, removedAt: null }, select: { userId: true, emailNotifications: true } });
export const nameOf = async (db: Db, userId: string) => (await db.user.findUnique({ where: { id: userId }, select: { name: true } }))?.name;
export const taskTitle = async (db: Db, workspaceId: string, id: string) => (await db.task.findFirst({ where: { workspaceId, id }, select: { title: true } }))?.title;
/** Rows that exist already are left alone. */
export const insert = (db: Db, data: Prisma.NotificationCreateManyInput[]) => db.notification.createMany({ data, skipDuplicates: true });
export const byKey = (db: Db, dedupeKey: string) =>
  db.notification.findUnique({ where: { dedupeKey }, include: { member: { include: { user: { select: { name: true, email: true } }, workspace: { select: { name: true, slug: true } } } } } });

export const list = (db: Db, workspaceId: string, userId: string, unread: boolean, beforeId: string | undefined, take: number) =>
  db.notification.findMany({ where: { workspaceId, userId, readAt: unread ? null : undefined, id: beforeId ? { lt: beforeId } : undefined }, orderBy: { id: 'desc' }, take });
export const unreadCount = (db: Db, workspaceId: string, userId: string) => db.notification.count({ where: { workspaceId, userId, readAt: null } });
export const markRead = (db: Db, workspaceId: string, userId: string, ids: string[] | null, now: Date) =>
  db.notification.updateMany({ where: { workspaceId, userId, readAt: null, id: ids ? { in: ids } : undefined }, data: { readAt: now } });
export const settings = (db: Db, workspaceId: string, userId: string) =>
  db.workspaceMember.findUniqueOrThrow({ where: { workspaceId_userId: { workspaceId, userId } }, select: { emailNotifications: true } });
export const saveSettings = (db: Db, workspaceId: string, userId: string, emailNotifications: boolean) =>
  db.workspaceMember.update({ where: { workspaceId_userId: { workspaceId, userId } }, data: { emailNotifications } });

export const timeZones = (db: Db) => db.workspace.findMany({ select: { id: true, timeZone: true } });
/** People with work due on `day` or late, with both counts. */
export const dueWork = (db: Db, workspaceId: string, day: string) => db.$queryRaw<{ userId: string; today: number; late: number }[]>`
  SELECT t.assignee_id AS "userId", count(*) FILTER (WHERE t.due_date = ${day}::date)::int AS today, count(*) FILTER (WHERE t.due_date < ${day}::date)::int AS late
  FROM tasks t JOIN projects p ON p.id = t.project_id
  WHERE t.workspace_id = ${workspaceId}::uuid AND t.assignee_id IS NOT NULL AND t.due_date <= ${day}::date
    AND t.status NOT IN ('DONE', 'CANCELED') AND t.archived_at IS NULL AND p.archived_at IS NULL
  GROUP BY t.assignee_id`;
