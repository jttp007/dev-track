import { z } from 'zod';
import { AddTeamMember, CreateTeam, Id, Team, TeamDetail, UpdateTeam } from '@devtrack/shared';
import { route } from '../../platform/http.ts';
import { InWorkspace, WithId } from '../../platform/params.ts';
import * as teams from './service.ts';

const tag = 'Teams';
const base = '/workspaces/:workspaceId/teams';

export const teamRoutes = [
  route({ method: 'get', path: base, access: 'VIEWER', tag, summary: 'List teams', params: InWorkspace, response: z.strictObject({ items: z.array(Team) }) }, ({ ctx }) => teams.list(ctx)),
  route({ method: 'post', path: base, access: 'ADMIN', tag, summary: 'Create a team', params: InWorkspace, body: CreateTeam, response: TeamDetail, status: 201 }, ({ ctx, body }) => teams.create(ctx, body)),
  route({ method: 'get', path: `${base}/:id`, access: 'VIEWER', tag, summary: 'A team with its projects and open work', params: WithId, response: TeamDetail }, ({ ctx, params }) => teams.get(ctx, params.id)),
  route({ method: 'patch', path: `${base}/:id`, access: 'ADMIN', tag, summary: 'Rename or describe a team', params: WithId, body: UpdateTeam, response: TeamDetail }, ({ ctx, params, body }) => teams.update(ctx, params.id, body)),
  route({ method: 'delete', path: `${base}/:id`, access: 'ADMIN', tag, summary: 'Archive a team that has no projects', params: WithId }, ({ ctx, params }) => teams.archive(ctx, params.id)),
  route({ method: 'post', path: `${base}/:id/members`, access: 'ADMIN', tag, summary: 'Add a member to a team', params: WithId, body: AddTeamMember, response: TeamDetail }, ({ ctx, params, body }) => teams.addMember(ctx, params.id, body.userId)),
  route({ method: 'delete', path: `${base}/:id/members/:userId`, access: 'ADMIN', tag, summary: 'Remove a member from a team', params: WithId.extend({ userId: Id }) }, ({ ctx, params }) => teams.removeMember(ctx, params.id, params.userId)),
];
