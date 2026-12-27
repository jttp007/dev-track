import { hasRole, mentionPattern } from '@devtrack/shared';
import { actingUser, type Ctx } from '../../platform/context.ts';
import { db, transaction, type Tx } from '../../platform/db.ts';
import { forbidden, notFound } from '../../platform/errors.ts';
import * as activity from '../activity/service.ts';
import { requireOpenProject } from '../projects/service.ts';
import * as repo from './repository.ts';

type Row = Awaited<ReturnType<typeof repo.comments>>[number];
const toDto = (c: Row) => ({ id: c.id, author: c.author.user, body: c.body, createdAt: c.createdAt, editedAt: c.editedAt, deleted: c.deletedAt !== null });

async function requireTask(tx: Tx | typeof db, ctx: Ctx, id: string) {
  const task = await repo.find(tx, ctx.workspace.id, id);
  if (!task) throw notFound('Task');
  return task;
}

export async function list(ctx: Ctx, taskId: string) {
  await requireTask(db, ctx, taskId);
  return { items: (await repo.comments(db, ctx.workspace.id, taskId)).map(toDto) };
}

const mentions = (body: string) => [...new Set([...body.matchAll(mentionPattern)].map((m) => m[2]!))];
/** History belongs to the task, and says which comment. The words stay in the comment row only. */
const event = (task: repo.TaskRow, commentId: string) =>
  ({ entity: { type: 'task', id: task.id, label: `${task.project.key}-${task.number}` }, projectId: task.projectId, data: { commentId } });

export async function add(ctx: Ctx, taskId: string, body: string) {
  return transaction(async (tx) => {
    const task = await requireTask(tx, ctx, taskId);
    await requireOpenProject(tx, ctx, task.projectId);
    const { id } = await repo.createComment(tx, { workspaceId: ctx.workspace.id, taskId, authorId: actingUser(ctx), body, createdAt: ctx.now, updatedAt: ctx.now });
    const base = event(task, id);
    await activity.record(tx, ctx, { type: 'comment.added', ...base, data: { ...base.data, mentionedUserIds: mentions(body) } });
    return toDto((await repo.findComment(tx, ctx.workspace.id, id))!);
  });
}

export async function edit(ctx: Ctx, id: string, body: string) {
  return transaction(async (tx) => {
    const comment = await repo.findComment(tx, ctx.workspace.id, id);
    if (!comment) throw notFound('Comment');
    if (comment.authorId !== actingUser(ctx)) throw forbidden();
    const task = await requireTask(tx, ctx, comment.taskId);
    await requireOpenProject(tx, ctx, task.projectId);
    await repo.updateComment(tx, id, { body, editedAt: ctx.now, updatedAt: ctx.now });
    const base = event(task, id);
    const known = new Set(mentions(comment.body));
    await activity.record(tx, ctx, { type: 'comment.edited', ...base, data: { ...base.data, mentionedUserIds: mentions(body).filter((m) => !known.has(m)) } });
    return toDto((await repo.findComment(tx, ctx.workspace.id, id))!);
  });
}

export async function remove(ctx: Ctx, id: string) {
  await transaction(async (tx) => {
    const comment = await repo.findComment(tx, ctx.workspace.id, id);
    if (!comment) throw notFound('Comment');
    if (comment.authorId !== actingUser(ctx) && !hasRole(ctx.workspace.role, 'ADMIN')) throw forbidden();
    const task = await requireTask(tx, ctx, comment.taskId);
    await repo.updateComment(tx, id, { body: '', deletedAt: ctx.now, updatedAt: ctx.now });
    await activity.record(tx, ctx, { type: 'comment.deleted', ...event(task, id) });
  });
}
