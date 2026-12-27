import type { Role } from '@devtrack/shared';
import type { Db, Prisma } from '../../platform/db.ts';

export const listForUser = (db: Db, userId: string) =>
  db.workspaceMember.findMany({ where: { userId, removedAt: null }, include: { workspace: true }, orderBy: { workspace: { name: 'asc' } } });
export const membership = (db: Db, workspaceId: string, userId: string) =>
  db.workspaceMember.findFirst({ where: { workspaceId, userId, removedAt: null }, include: { workspace: true } });

export const createWorkspace = (db: Db, data: Prisma.WorkspaceUncheckedCreateInput) => db.workspace.create({ data });
export const updateWorkspace = (db: Db, id: string, data: Prisma.WorkspaceUncheckedUpdateInput) => db.workspace.update({ where: { id }, data });
export const slugsLike = (db: Db, slug: string) => db.workspace.findMany({ where: { slug: { startsWith: slug } }, select: { slug: true } });

export const members = (db: Db, workspaceId: string) =>
  db.workspaceMember.findMany({ where: { workspaceId, removedAt: null }, include: { user: { select: { id: true, name: true, email: true } } }, orderBy: { user: { name: 'asc' } } });
export const member = (db: Db, workspaceId: string, userId: string) =>
  db.workspaceMember.findFirst({ where: { workspaceId, userId, removedAt: null }, include: { user: { select: { id: true, name: true, email: true } } } });
export const addMember = (db: Db, workspaceId: string, userId: string, role: Role, now: Date) =>
  db.workspaceMember.upsert({
    where: { workspaceId_userId: { workspaceId, userId } },
    create: { workspaceId, userId, role, createdAt: now },
    update: { role, removedAt: null },
  });
export const setRole = (db: Db, workspaceId: string, userId: string, role: Role) =>
  db.workspaceMember.update({ where: { workspaceId_userId: { workspaceId, userId } }, data: { role } });
export const removeMember = async (db: Db, workspaceId: string, userId: string, now: Date) => {
  await db.teamMember.deleteMany({ where: { workspaceId, userId } });
  await db.workspaceMember.update({ where: { workspaceId_userId: { workspaceId, userId } }, data: { removedAt: now } });
};
/** Locks the owner rows, so two owners cannot leave at the same moment and orphan the workspace. */
export const lockOwners = (db: Db, workspaceId: string) =>
  db.$queryRaw<{ user_id: string }[]>`SELECT user_id FROM workspace_members WHERE workspace_id = ${workspaceId}::uuid AND role = 'OWNER' AND removed_at IS NULL FOR UPDATE`;

export const createInvitation = (db: Db, data: Prisma.InvitationUncheckedCreateInput) => db.invitation.create({ data });
export const pendingInvitations = (db: Db, workspaceId: string, now: Date) =>
  db.invitation.findMany({ where: { workspaceId, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } }, orderBy: { createdAt: 'desc' } });
export const revokeInvitations = (db: Db, where: { workspaceId: string; id?: string; email?: string }, now: Date) =>
  db.invitation.updateMany({ where: { ...where, acceptedAt: null, revokedAt: null }, data: { revokedAt: now } });
export const usableInvitation = (db: Db, tokenHash: string, now: Date) =>
  db.invitation.findFirst({ where: { OR: [{ tokenHash }, { emailTokenHash: tokenHash }], acceptedAt: null, revokedAt: null, expiresAt: { gt: now } }, include: { workspace: true } });
export const openInvitation = (db: Db, id: string, now: Date) =>
  db.invitation.findFirst({ where: { id, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } }, include: { workspace: true } });
export const setEmailToken = (db: Db, id: string, emailTokenHash: string) => db.invitation.update({ where: { id }, data: { emailTokenHash } });
export const acceptInvitation = (db: Db, id: string, now: Date) =>
  db.invitation.updateMany({ where: { id, acceptedAt: null, revokedAt: null }, data: { acceptedAt: now } });
export const userNames = (db: Db, ids: string[]) => db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
