import { CreateMilestone, CreateProject, Milestone, MilestoneList, MilestoneQuery, Project, ProjectList, ProjectQuery, UpdateMilestone, UpdateProject } from '@devtrack/shared';
import { route } from '../../platform/http.ts';
import { InWorkspace, WithId } from '../../platform/params.ts';
import * as projects from './service.ts';

const base = '/workspaces/:workspaceId';
const tag = 'Projects';

export const projectRoutes = [
  route({ method: 'get', path: `${base}/projects`, access: 'VIEWER', tag, summary: 'List projects with progress', params: InWorkspace, query: ProjectQuery, response: ProjectList }, ({ ctx, query }) => projects.list(ctx, query)),
  route({ method: 'post', path: `${base}/projects`, access: 'ADMIN', tag, summary: 'Create a project', params: InWorkspace, body: CreateProject, response: Project, status: 201 }, ({ ctx, body }) => projects.create(ctx, body)),
  route({ method: 'get', path: `${base}/projects/:id`, access: 'VIEWER', tag, summary: 'A project with progress', params: WithId, response: Project }, ({ ctx, params }) => projects.get(ctx, params.id)),
  route({ method: 'patch', path: `${base}/projects/:id`, access: 'MEMBER', tag, summary: 'Change a project', params: WithId, body: UpdateProject, response: Project }, ({ ctx, params, body }) => projects.update(ctx, params.id, body)),
  route({ method: 'delete', path: `${base}/projects/:id`, access: 'ADMIN', tag, summary: 'Archive a project. Its content becomes read-only', params: WithId }, ({ ctx, params }) => projects.archive(ctx, params.id)),
  route({ method: 'get', path: `${base}/milestones`, access: 'VIEWER', tag, summary: 'List milestones with progress', params: InWorkspace, query: MilestoneQuery, response: MilestoneList }, ({ ctx, query }) => projects.listMilestones(ctx, query.projectId)),
  route({ method: 'post', path: `${base}/milestones`, access: 'MEMBER', tag, summary: 'Create a milestone', params: InWorkspace, body: CreateMilestone, response: Milestone, status: 201 }, ({ ctx, body }) => projects.createMilestone(ctx, body)),
  route({ method: 'patch', path: `${base}/milestones/:id`, access: 'MEMBER', tag, summary: 'Change, complete or reopen a milestone', params: WithId, body: UpdateMilestone, response: Milestone }, ({ ctx, params, body }) => projects.updateMilestone(ctx, params.id, body)),
  route({ method: 'delete', path: `${base}/milestones/:id`, access: 'MEMBER', tag, summary: 'Archive a milestone that has no tasks', params: WithId }, ({ ctx, params }) => projects.archiveMilestone(ctx, params.id)),
];
