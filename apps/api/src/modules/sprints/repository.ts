import type { SprintOutcome, SprintState } from '@devtrack/shared';
import { Prisma, type Db } from '../../platform/db.ts';

const project = { project: { select: { id: true, key: true, name: true } } } satisfies Prisma.SprintInclude;

export const list = (db: Db, workspaceId: string, filter: { projectId?: string; state?: SprintState[] }) =>
  db.sprint.findMany({
    where: { workspaceId, projectId: filter.projectId, state: filter.state && { in: filter.state }, archivedAt: null, project: { archivedAt: null } },
    include: project, orderBy: [{ startsOn: 'desc' }, { id: 'desc' }],
  });
export const find = (db: Db, workspaceId: string, id: string) => db.sprint.findFirst({ where: { workspaceId, id, archivedAt: null }, include: project });
export const create = (db: Db, data: Prisma.SprintUncheckedCreateInput) => db.sprint.create({ data });
export const update = (db: Db, workspaceId: string, id: string, version: number, data: Prisma.SprintUncheckedUpdateManyInput) =>
  db.sprint.updateMany({ where: { workspaceId, id, version }, data: { ...data, version: { increment: 1 } } });
export const activeIn = (db: Db, projectId: string) => db.sprint.findFirst({ where: { projectId, state: 'ACTIVE' }, select: { id: true, name: true } });

export const openMembership = (db: Db, workspaceId: string, taskId: string) =>
  db.sprintMembership.findFirst({ where: { workspaceId, taskId, removedAt: null }, include: { sprint: { select: { state: true } } } });
export const openMemberships = (db: Db, workspaceId: string, sprintId: string) =>
  db.sprintMembership.findMany({ where: { workspaceId, sprintId, removedAt: null }, include: { task: { select: { id: true, status: true, estimate: true } } } });
export const addMembership = (db: Db, data: Prisma.SprintMembershipUncheckedCreateInput) => db.sprintMembership.create({ data });
export const closeMembership = (db: Db, id: string, now: Date, outcome: SprintOutcome | null, pointsAtExit: number | null) =>
  db.sprintMembership.update({ where: { id }, data: { removedAt: now, outcome, pointsAtExit, updatedAt: now } });

/** Fixes the planned scope: every task now in the sprint gets its origin and its estimate at the start. */
export const setOrigins = (db: Db, workspaceId: string, sprintId: string, now: Date) => db.$executeRaw`
  UPDATE sprint_memberships m
  SET points_at_entry = t.estimate, updated_at = ${now},
      origin = CASE WHEN (SELECT p.outcome FROM sprint_memberships p WHERE p.task_id = m.task_id AND p.removed_at IS NOT NULL AND p.outcome IS NOT NULL
                          ORDER BY p.removed_at DESC LIMIT 1) = 'SPILLED' THEN 'CARRIED_OVER' ELSE 'PLANNED' END::"SprintOrigin"
  FROM tasks t
  WHERE t.id = m.task_id AND m.workspace_id = ${workspaceId}::uuid AND m.sprint_id = ${sprintId}::uuid AND m.removed_at IS NULL`;

/** Memberships that count: still open, or closed with an outcome after the sprint had started. */
export const items = (db: Db, workspaceId: string, sprintId: string) =>
  db.sprintMembership.findMany({ where: { workspaceId, sprintId, OR: [{ removedAt: null }, { outcome: { not: null } }] }, orderBy: [{ addedAt: 'asc' }, { id: 'asc' }] });

export interface Totals { sprint_id: string; tasks: number; done: number; points: number; done_points: number }
export const totals = (db: Db, workspaceId: string) => db.$queryRaw<Totals[]>`
  WITH m AS (
    SELECT m.sprint_id, coalesce(CASE WHEN m.removed_at IS NULL THEN t.estimate ELSE m.points_at_exit END, 0) AS points,
           CASE WHEN m.removed_at IS NULL THEN t.status = 'DONE' ELSE m.outcome = 'COMPLETED' END AS done
    FROM sprint_memberships m JOIN tasks t ON t.id = m.task_id
    WHERE m.workspace_id = ${workspaceId}::uuid AND (m.removed_at IS NULL OR m.outcome IN ('COMPLETED', 'SPILLED'))
  )
  SELECT sprint_id, count(*)::int AS tasks, count(*) FILTER (WHERE done)::int AS done, sum(points)::int AS points, coalesce(sum(points) FILTER (WHERE done), 0)::int AS done_points
  FROM m GROUP BY sprint_id`;

export const velocity = (db: Db, workspaceId: string, projectId: string) => db.$queryRaw<{ id: string; name: string; completed_at: Date; planned: number; completed: number }[]>`
  SELECT s.id, s.name, s.completed_at,
         coalesce(sum(m.points_at_entry) FILTER (WHERE m.origin IN ('PLANNED', 'CARRIED_OVER')), 0)::int AS planned,
         coalesce(sum(m.points_at_exit) FILTER (WHERE m.outcome = 'COMPLETED'), 0)::int AS completed
  FROM sprints s LEFT JOIN sprint_memberships m ON m.sprint_id = s.id
  WHERE s.workspace_id = ${workspaceId}::uuid AND s.project_id = ${projectId}::uuid AND s.state = 'COMPLETED' AND s.archived_at IS NULL
  GROUP BY s.id ORDER BY s.completed_at DESC LIMIT 8`;
export const assignees = (db: Db, workspaceId: string, sprintId: string) =>
  db.sprintMembership.findMany({ where: { workspaceId, sprintId, origin: { not: null } }, select: { task: { select: { assigneeId: true } } } });
