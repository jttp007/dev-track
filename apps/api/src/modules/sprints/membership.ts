import type { TaskStatus } from '@devtrack/shared';
import type { Ctx } from '../../platform/context.ts';
import type { Tx } from '../../platform/db.ts';
import { invalidField } from '../../platform/errors.ts';
import * as repo from './repository.ts';

/**
 * Records that a task leaves its sprint and enters another (or none). See the table in docs/data-model.md:
 * leaving an active sprint counts as DROPPED, leaving a planned one does not count at all.
 */
export async function moveMembership(tx: Tx, ctx: Ctx, task: { id: string; projectId: string; status: TaskStatus; estimate: number | null }, sprintId: string | null) {
  const open = await repo.openMembership(tx, ctx.workspace.id, task.id);
  if (open) await repo.closeMembership(tx, open.id, ctx.now, open.sprint.state === 'ACTIVE' ? 'DROPPED' : null, task.estimate);
  if (!sprintId) return null;

  const sprint = await repo.find(tx, ctx.workspace.id, sprintId);
  if (!sprint || sprint.projectId !== task.projectId || sprint.state === 'COMPLETED') throw invalidField('sprintId', 'Choose an open sprint of this project');
  if (task.status === 'DONE' || task.status === 'CANCELED') throw invalidField('sprintId', 'A finished task cannot be added to a sprint');
  const active = sprint.state === 'ACTIVE';
  await repo.addMembership(tx, {
    workspaceId: ctx.workspace.id, sprintId, taskId: task.id, addedAt: ctx.now, createdAt: ctx.now, updatedAt: ctx.now,
    origin: active ? 'ADDED_LATER' : null, pointsAtEntry: active ? task.estimate : null,
  });
  return sprint;
}
