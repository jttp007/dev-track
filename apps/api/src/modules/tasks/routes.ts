import { z } from 'zod';
import { Board, BoardQuery, Comment, CommentList, CreateTask, Id, MoveTask, Task, TaskPage, TaskQuery, UpdateTask, WriteComment } from '@devtrack/shared';
import { route } from '../../platform/http.ts';
import { InWorkspace, WithId } from '../../platform/params.ts';
import * as comments from './comments.ts';
import * as tasks from './service.ts';

const base = '/workspaces/:workspaceId';
const tag = 'Tasks';
const ByIdOrKey = z.object({ workspaceId: Id, id: z.union([Id, z.string().regex(/^[A-Za-z][A-Za-z0-9]*-\d{1,9}$/)]) });

export const taskRoutes = [
  route({ method: 'get', path: `${base}/tasks`, access: 'VIEWER', tag, summary: 'List tasks with filters', params: InWorkspace, query: TaskQuery, response: TaskPage }, ({ ctx, query }) => tasks.list(ctx, query)),
  route({ method: 'post', path: `${base}/tasks`, access: 'MEMBER', tag, summary: 'Create a task', params: InWorkspace, body: CreateTask, response: Task, status: 201 }, ({ ctx, body }) => tasks.create(ctx, body)),
  route({ method: 'get', path: `${base}/board`, access: 'VIEWER', tag, summary: 'A project\'s tasks by status, in board order', params: InWorkspace, query: BoardQuery, response: Board }, ({ ctx, query }) => tasks.board(ctx, query)),
  route({ method: 'get', path: `${base}/tasks/:id`, access: 'VIEWER', tag, summary: 'A task, by ID or by key such as DEV-42', params: ByIdOrKey, response: Task }, ({ ctx, params }) => tasks.get(ctx, params.id)),
  route({ method: 'patch', path: `${base}/tasks/:id`, access: 'MEMBER', tag, summary: 'Change a task', params: WithId, body: UpdateTask, response: Task }, ({ ctx, params, body }) => tasks.update(ctx, params.id, body)),
  route({ method: 'post', path: `${base}/tasks/:id/move`, access: 'MEMBER', tag, summary: 'Place a card on the board', params: WithId, body: MoveTask, response: Task }, ({ ctx, params, body }) => tasks.move(ctx, params.id, body)),
  route({ method: 'delete', path: `${base}/tasks/:id`, access: 'MEMBER', tag, summary: 'Archive a task', params: WithId }, ({ ctx, params }) => tasks.archive(ctx, params.id)),
  route({ method: 'get', path: `${base}/tasks/:id/comments`, access: 'VIEWER', tag, summary: 'List a task\'s comments', params: WithId, response: CommentList }, ({ ctx, params }) => comments.list(ctx, params.id)),
  route({ method: 'post', path: `${base}/tasks/:id/comments`, access: 'MEMBER', tag, summary: 'Comment on a task', params: WithId, body: WriteComment, response: Comment, status: 201 }, ({ ctx, params, body }) => comments.add(ctx, params.id, body.body)),
  route({ method: 'patch', path: `${base}/comments/:id`, access: 'MEMBER', tag, summary: 'Edit your own comment', params: WithId, body: WriteComment, response: Comment }, ({ ctx, params, body }) => comments.edit(ctx, params.id, body.body)),
  route({ method: 'delete', path: `${base}/comments/:id`, access: 'MEMBER', tag, summary: 'Delete a comment and its text', params: WithId }, ({ ctx, params }) => comments.remove(ctx, params.id)),
];
