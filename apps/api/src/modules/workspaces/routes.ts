import { z } from 'zod';
import { AcceptInvitation, CreateInvitation, CreateWorkspace, CreatedInvitation, Invitation, InvitationPreview, Member, UpdateMember, UpdateWorkspace, Workspace } from '@devtrack/shared';
import { route } from '../../platform/http.ts';
import { InWorkspace, WithId } from '../../platform/params.ts';
import * as workspaces from './service.ts';

const tag = 'Workspaces';
const base = '/workspaces/:workspaceId';

export const workspaceRoutes = [
  route({ method: 'post', path: '/workspaces', access: 'user', tag, summary: 'Create a workspace and become its owner', body: CreateWorkspace, response: Workspace, status: 201 },
    ({ session, body, requestId, now }) => workspaces.create(session.user.id, body, requestId, now)),
  route({ method: 'patch', path: base, access: 'OWNER', tag, summary: 'Rename the workspace or change its time zone', params: InWorkspace, body: UpdateWorkspace, response: Workspace },
    ({ ctx, body }) => workspaces.update(ctx, body)),
  route({ method: 'get', path: `${base}/members`, access: 'VIEWER', tag, summary: 'List members', params: InWorkspace, response: z.strictObject({ items: z.array(Member) }) },
    async ({ ctx }) => ({ items: await workspaces.listMembers(ctx) })),
  route({ method: 'patch', path: `${base}/members/:id`, access: 'OWNER', tag, summary: 'Change a member\'s role', params: WithId, body: UpdateMember, response: Member },
    ({ ctx, params, body }) => workspaces.changeRole(ctx, params.id, body.role)),
  route({ method: 'delete', path: `${base}/members/:id`, access: 'VIEWER', tag, summary: 'Remove a member, or leave the workspace', params: WithId },
    ({ ctx, params }) => workspaces.removeMember(ctx, params.id)),
  route({ method: 'get', path: `${base}/invitations`, access: 'ADMIN', tag, summary: 'List open invitations', params: InWorkspace, response: z.strictObject({ items: z.array(Invitation) }) },
    async ({ ctx }) => ({ items: await workspaces.listInvitations(ctx) })),
  route({ method: 'post', path: `${base}/invitations`, access: 'ADMIN', tag, summary: 'Invite a person. The link is returned once', params: InWorkspace, body: CreateInvitation, response: CreatedInvitation, status: 201 },
    ({ ctx, body }) => workspaces.invite(ctx, body)),
  route({ method: 'delete', path: `${base}/invitations/:id`, access: 'ADMIN', tag, summary: 'Withdraw an invitation', params: WithId },
    ({ ctx, params }) => workspaces.revokeInvitation(ctx, params.id)),
  route({ method: 'post', path: '/invitations/preview', access: 'public', limited: true, tag, summary: 'What an invitation link is for', body: AcceptInvitation, response: InvitationPreview },
    ({ body, now }) => workspaces.previewInvitation(body.token, now)),
  route({ method: 'post', path: '/invitations/accept', access: 'user', limited: true, tag, summary: 'Join a workspace', body: AcceptInvitation, response: Workspace },
    ({ session, body, requestId, now }) => workspaces.acceptInvitation(session, body.token, requestId, now)),
];
