import { z } from 'zod';
import { CompleteSprint, CreateSprint, Id, SprintDetail, SprintList, SprintQuery, StartSprint, UpdateSprint, Velocity } from '@devtrack/shared';
import { route } from '../../platform/http.ts';
import { InWorkspace, WithId } from '../../platform/params.ts';
import * as sprints from './service.ts';

const base = '/workspaces/:workspaceId/sprints';
const tag = 'Sprints';

export const sprintRoutes = [
  route({ method: 'get', path: base, access: 'VIEWER', tag, summary: 'List sprints', params: InWorkspace, query: SprintQuery, response: SprintList }, ({ ctx, query }) => sprints.list(ctx, query)),
  route({ method: 'post', path: base, access: 'MEMBER', tag, summary: 'Plan a sprint', params: InWorkspace, body: CreateSprint, response: SprintDetail, status: 201 }, ({ ctx, body }) => sprints.create(ctx, body)),
  route({ method: 'get', path: `${base}/velocity`, access: 'VIEWER', tag, summary: 'Planned and completed points of the last completed sprints', params: InWorkspace, query: z.strictObject({ projectId: Id }), response: Velocity }, ({ ctx, query }) => sprints.velocity(ctx, query.projectId)),
  route({ method: 'get', path: `${base}/:id`, access: 'VIEWER', tag, summary: 'A sprint with its tasks, origins and outcomes', params: WithId, response: SprintDetail }, ({ ctx, params }) => sprints.get(ctx, params.id)),
  route({ method: 'patch', path: `${base}/:id`, access: 'MEMBER', tag, summary: 'Change a sprint', params: WithId, body: UpdateSprint, response: SprintDetail }, ({ ctx, params, body }) => sprints.update(ctx, params.id, body)),
  route({ method: 'post', path: `${base}/:id/start`, access: 'MEMBER', tag, summary: 'Start a sprint and fix its planned scope', params: WithId, body: StartSprint, response: SprintDetail }, ({ ctx, params, body }) => sprints.start(ctx, params.id, body.version)),
  route({ method: 'post', path: `${base}/:id/complete`, access: 'MEMBER', tag, summary: 'Complete a sprint and record every outcome', params: WithId, body: CompleteSprint, response: SprintDetail }, ({ ctx, params, body }) => sprints.complete(ctx, params.id, body)),
  route({ method: 'delete', path: `${base}/:id`, access: 'MEMBER', tag, summary: 'Remove an empty planned sprint', params: WithId }, ({ ctx, params }) => sprints.archive(ctx, params.id)),
];
