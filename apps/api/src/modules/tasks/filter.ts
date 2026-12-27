import { addDays, openStatuses, startOfDay, type TaskFilter } from '@devtrack/shared';
import { actingUser, today, type Ctx } from '../../platform/context.ts';
import { fromDay, type Prisma } from '../../platform/db.ts';

/** One translation of the filters, used by the list, the board and the Overview numbers, so they always agree. */
export function taskWhere(ctx: Ctx, f: Partial<TaskFilter>): Prisma.TaskWhereInput {
  const and: Prisma.TaskWhereInput[] = [];
  const now = today(ctx);
  if (f.due === 'overdue') and.push({ dueDate: { lt: fromDay(now) }, status: { in: [...openStatuses] } });
  if (f.due === 'next7') and.push({ dueDate: { gte: fromDay(now), lte: fromDay(addDays(now, 7)) }, status: { in: [...openStatuses] } });
  if (f.completedFrom) and.push({ completedAt: { gte: startOfDay(f.completedFrom, ctx.workspace.timeZone) } });
  if (f.completedTo) and.push({ completedAt: { lt: startOfDay(addDays(f.completedTo, 1), ctx.workspace.timeZone) } });
  if (f.q) {
    const key = /^([a-z][a-z0-9]*)-(\d{1,9})$/i.exec(f.q);
    and.push(key ? { number: Number(key[2]), project: { key: key[1]!.toUpperCase() } } : { title: { contains: f.q, mode: 'insensitive' } });
  }
  return {
    workspaceId: ctx.workspace.id,
    projectId: f.projectId,
    project: { archivedAt: null },
    status: f.status && { in: f.status },
    type: f.type && { in: f.type },
    priority: f.priority && { in: f.priority },
    assigneeId: f.assigneeId === 'me' ? actingUser(ctx) : f.assigneeId === 'none' ? null : f.assigneeId,
    milestoneId: f.milestoneId,
    sprintId: f.sprintId === 'none' ? null : f.sprintId,
    archivedAt: f.archived === 'true' ? { not: null } : null,
    AND: and,
  };
}
