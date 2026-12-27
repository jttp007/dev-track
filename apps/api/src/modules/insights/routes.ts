import { z } from 'zod';
import { Burndown, CycleTime, Id, InsightQuery, SprintFlow, TaskHistory, Waiting, WorkDistribution } from '@devtrack/shared';
import { route } from '../../platform/http.ts';
import { InWorkspace, WithId } from '../../platform/params.ts';
import * as insights from './service.ts';

const tag = 'Insights';
const base = '/workspaces/:workspaceId';
export const insightRoutes = [
  route({ method: 'get', path: `${base}/tasks/:id/history`, access: 'VIEWER', tag, summary: 'Everything that happened to a task, oldest first', params: WithId, response: TaskHistory }, ({ ctx, params }) => insights.taskHistory(ctx, params.id)),
  route({ method: 'get', path: `${base}/sprints/:id/burndown`, access: 'VIEWER', tag, summary: 'Unfinished work at the end of each day of a sprint', params: WithId, response: Burndown }, ({ ctx, params }) => insights.burndown(ctx, params.id)),
  route({ method: 'get', path: `${base}/sprints/:id/flow`, access: 'VIEWER', tag, summary: 'How tasks entered a sprint and how they left it', params: WithId, response: SprintFlow }, ({ ctx, params }) => insights.sprintFlow(ctx, params.id)),
  route({ method: 'get', path: `${base}/insights/cycle-time`, access: 'VIEWER', tag, summary: 'Cycle time and time in each status of the tasks finished in a period', params: InWorkspace, query: InsightQuery, response: CycleTime }, ({ ctx, query }) => insights.cycleTime(ctx, query)),
  route({ method: 'get', path: `${base}/insights/waiting`, access: 'VIEWER', tag, summary: 'Started tasks that have been in their status for the longest time', params: InWorkspace, query: z.strictObject({ projectId: Id.optional() }), response: Waiting }, ({ ctx, query }) => insights.waiting(ctx, query.projectId)),
  route({ method: 'get', path: `${base}/insights/work-distribution`, access: 'VIEWER', tag, summary: 'Finished tasks by type, and open tasks by assignee', params: InWorkspace, query: InsightQuery, response: WorkDistribution }, ({ ctx, query }) => insights.workDistribution(ctx, query)),
];
