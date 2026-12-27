import { randomBytes } from 'node:crypto';
import { hasRole, type Role } from '@devtrack/shared';
import { config } from '../../platform/config.ts';
import { actingUser, type Ctx } from '../../platform/context.ts';
import { db, transaction, type Db } from '../../platform/db.ts';
import { AppError, forbidden, invalidField, invalidTransition, notFound } from '../../platform/errors.ts';
import type { Session } from '../../platform/http.ts';
import * as activity from '../activity/service.ts';
import { hashToken, newToken } from '../auth/service.ts';
import * as repo from './repository.ts';

const INVITATION_DAYS = 7;

const toDto = (w: { id: string; slug: string; name: string; timeZone: string; isDemo: boolean }, role: Role) =>
  ({ id: w.id, slug: w.slug, name: w.name, timeZone: w.timeZone, isDemo: w.isDemo, role });

export const listForUser = async (userId: string) => (await repo.listForUser(db, userId)).map((m) => toDto(m.workspace, m.role));

/** Someone who does not belong to the workspace gets 404, so they cannot learn that it exists. */
export async function authorize(session: Session, workspaceId: string, needed: Role, requestId: string, now: Date): Promise<Ctx> {
  const membership = /^[0-9a-f-]{36}$/i.test(workspaceId) ? await repo.membership(db, workspaceId, session.user.id) : null;
  if (!membership) throw notFound('Workspace');
  if (!hasRole(membership.role, needed)) throw forbidden();
  const { id, slug, timeZone } = membership.workspace;
  return { requestId, now, actor: { type: 'USER', id: session.user.id }, workspace: { id, slug, timeZone, role: membership.role } };
}

export async function create(userId: string, input: { name: string; timeZone: string }, requestId: string, now: Date, isDemo = false) {
  const base = input.name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'workspace';
  return transaction(async (tx) => {
    const taken = new Set((await repo.slugsLike(tx, base)).map((w) => w.slug));
    const slug = taken.has(base) ? `${base}-${randomBytes(3).toString('hex')}` : base;
    const workspace = await repo.createWorkspace(tx, { ...input, slug, isDemo, createdAt: now, updatedAt: now });
    await repo.addMember(tx, workspace.id, userId, 'OWNER', now);
    const ctx: Ctx = { requestId, now, actor: { type: 'USER', id: userId }, workspace: { id: workspace.id, slug, timeZone: input.timeZone, role: 'OWNER' } };
    await activity.record(tx, ctx, { type: 'workspace.created', entity: { type: 'workspace', id: workspace.id, label: workspace.name } });
    return toDto(workspace, 'OWNER');
  });
}

export async function update(ctx: Ctx, input: { name?: string; timeZone?: string }) {
  return transaction(async (tx) => {
    const workspace = await repo.updateWorkspace(tx, ctx.workspace.id, input);
    await activity.record(tx, ctx, { type: 'workspace.updated', entity: { type: 'workspace', id: workspace.id, label: workspace.name }, data: { changes: Object.keys(input) } });
    return toDto(workspace, ctx.workspace.role);
  });
}

export async function listMembers(ctx: Ctx) {
  return (await repo.members(db, ctx.workspace.id)).map((m) => ({ ...m.user, role: m.role, joinedAt: m.createdAt }));
}

/** Resolves a person who may be given work. Someone who has left may not. */
export async function requireMember(tx: Db, ctx: Ctx, userId: string, field: string) {
  const member = await repo.member(tx, ctx.workspace.id, userId);
  if (!member) throw invalidField(field, 'Choose a member of this workspace');
  return member.user;
}

async function keepAnOwner(tx: Db, ctx: Ctx, userId: string) {
  const owners = await repo.lockOwners(tx, ctx.workspace.id);
  if (owners.length === 1 && owners[0]!.user_id === userId) throw invalidTransition('A workspace needs at least one owner');
}

export async function changeRole(ctx: Ctx, userId: string, role: Role) {
  return transaction(async (tx) => {
    if (role !== 'OWNER') await keepAnOwner(tx, ctx, userId);
    const member = await repo.member(tx, ctx.workspace.id, userId);
    if (!member) throw notFound('Member');
    if (member.role !== role) {
      await repo.setRole(tx, ctx.workspace.id, userId, role);
      await activity.record(tx, ctx, { type: 'member.role_changed', entity: { type: 'member', id: userId, label: member.user.name }, data: { from: member.role, to: role } });
    }
    return { ...member.user, role, joinedAt: member.createdAt };
  });
}

/** Admins remove members and viewers; only owners remove admins and owners. Anyone may leave. */
export async function removeMember(ctx: Ctx, userId: string) {
  await transaction(async (tx) => {
    const member = await repo.member(tx, ctx.workspace.id, userId);
    if (!member) throw notFound('Member');
    const leaving = userId === actingUser(ctx);
    if (!leaving && !hasRole(ctx.workspace.role, hasRole(member.role, 'ADMIN') ? 'OWNER' : 'ADMIN')) throw forbidden();
    await keepAnOwner(tx, ctx, userId);
    await repo.removeMember(tx, ctx.workspace.id, userId, ctx.now);
    await activity.record(tx, ctx, { type: 'member.removed', entity: { type: 'member', id: userId, label: member.user.name }, data: { left: leaving } });
  });
}

export async function listInvitations(ctx: Ctx) {
  const rows = await repo.pendingInvitations(db, ctx.workspace.id, ctx.now);
  const names = new Map((await repo.userNames(db, rows.map((i) => i.invitedById))).map((u) => [u.id, u.name]));
  return rows.map((i) => ({ id: i.id, email: i.email, role: i.role, expiresAt: i.expiresAt, invitedBy: names.get(i.invitedById) ?? '' }));
}

export const invitationLink = (token: string) => `${config.WEB_ORIGIN}/invite#${token}`;

export async function invite(ctx: Ctx, input: { email: string; role: Role }) {
  // Otherwise an admin could create admins, which the role table reserves for owners.
  if (input.role === 'ADMIN' && ctx.workspace.role !== 'OWNER') throw forbidden();
  const token = newToken();
  return transaction(async (tx) => {
    const members = await repo.members(tx, ctx.workspace.id);
    if (members.some((m) => m.user.email === input.email)) throw invalidField('email', 'This person is already a member');
    await repo.revokeInvitations(tx, { workspaceId: ctx.workspace.id, email: input.email }, ctx.now);
    const invitedById = actingUser(ctx);
    const invitation = await repo.createInvitation(tx, {
      workspaceId: ctx.workspace.id, ...input, invitedById, tokenHash: hashToken(token), createdAt: ctx.now, expiresAt: new Date(ctx.now.getTime() + INVITATION_DAYS * 86_400_000),
    });
    // The email address stays out of the event; the invitation row holds it.
    await activity.record(tx, ctx, { type: 'member.invited', entity: { type: 'invitation', id: invitation.id, label: 'Invitation' }, data: { role: input.role } });
    const inviter = members.find((m) => m.userId === invitedById)!;
    return { id: invitation.id, email: input.email, role: input.role, expiresAt: invitation.expiresAt, invitedBy: inviter.user.name, link: invitationLink(token) };
  });
}

/**
 * What the invitation email says, or null when there is nothing to send any more. The link gets a fresh token here,
 * because tokens never travel through events, jobs or logs. After a retry only the newest email works.
 */
export async function invitationMail(id: string, now: Date) {
  const invitation = await repo.openInvitation(db, id, now);
  if (!invitation) return null;
  const token = newToken();
  await repo.setEmailToken(db, id, hashToken(token));
  const [inviter] = await repo.userNames(db, [invitation.invitedById]);
  return { to: invitation.email, workspace: invitation.workspace.name, inviter: inviter?.name ?? 'A colleague', link: invitationLink(token), expiresAt: invitation.expiresAt };
}

export async function revokeInvitation(ctx: Ctx, id: string) {
  const { count } = await repo.revokeInvitations(db, { workspaceId: ctx.workspace.id, id }, ctx.now);
  if (!count) throw notFound('Invitation');
}

const unusable = () => new AppError(404, 'not_found', 'This invitation has expired, was used or was replaced. Ask for a new one');

export async function previewInvitation(token: string, now: Date) {
  const invitation = await repo.usableInvitation(db, hashToken(token), now);
  if (!invitation) throw unusable();
  return { workspaceName: invitation.workspace.name, email: invitation.email, role: invitation.role };
}

export async function acceptInvitation(session: Session, token: string, requestId: string, now: Date) {
  return transaction(async (tx) => {
    const invitation = await repo.usableInvitation(tx, hashToken(token), now);
    if (!invitation) throw unusable();
    if (invitation.email !== session.user.email) throw new AppError(403, 'forbidden', `This invitation is for ${invitation.email}. Sign in with that address`);
    if (!(await repo.acceptInvitation(tx, invitation.id, now)).count) throw unusable();
    await repo.addMember(tx, invitation.workspaceId, session.user.id, invitation.role, now);
    const { workspace } = invitation;
    const ctx: Ctx = { requestId, now, actor: { type: 'USER', id: session.user.id }, workspace: { id: workspace.id, slug: workspace.slug, timeZone: workspace.timeZone, role: invitation.role } };
    await activity.record(tx, ctx, { type: 'member.joined', entity: { type: 'member', id: session.user.id, label: session.user.name }, data: { role: invitation.role } });
    return toDto(workspace, invitation.role);
  });
}
