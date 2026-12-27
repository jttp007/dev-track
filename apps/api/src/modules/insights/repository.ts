import type { FlowEnd, SprintOrigin, TaskStatus, TaskType } from '@devtrack/shared';
import { Prisma, type Db } from '../../platform/db.ts';

/**
 * Replaces the status spans of one task, or of all tasks, with what the events say.
 * Always from all events and never from the last result, so repeated, late or shuffled messages cannot make them wrong.
 */
export async function rebuildSpans(db: Db, taskId?: string) {
  const [one, only] = taskId ? [Prisma.sql`WHERE task_id = ${taskId}::uuid`, Prisma.sql`AND entity_id = ${taskId}::uuid`] : [Prisma.empty, Prisma.empty];
  await db.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended('spans', 0))`;
  if (taskId) await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`span:${taskId}`}, 0))`;
  await db.$executeRaw`DELETE FROM task_status_spans ${one}`;
  return db.$executeRaw`
    INSERT INTO task_status_spans (workspace_id, task_id, position, status, entered_at, exited_at)
    SELECT workspace_id, entity_id, row_number() OVER w, status, at, lead(at) OVER w
    FROM (
      -- Two requests at the same moment can be saved in the other order than they arrived. The running maximum keeps time going forward.
      SELECT workspace_id, entity_id, seq, (CASE type WHEN 'task.created' THEN data->>'status' ELSE data->>'to' END)::"TaskStatus" AS status, max(occurred_at) OVER (PARTITION BY entity_id ORDER BY seq) AS at
      FROM activity_events WHERE type IN ('task.created', 'task.status_changed') ${only}
    ) e
    WINDOW w AS (PARTITION BY entity_id ORDER BY seq)`;
}
/** Keeps single rebuilds out while everything is rebuilt. */
export const lockAllSpans = (db: Db) => db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('spans', 0))`;

export const spansOf = (db: Db, workspaceId: string, taskId: string) => db.taskStatusSpan.findMany({ where: { workspaceId, taskId }, orderBy: { position: 'asc' } });
export const deploymentsOf = (db: Db, workspaceId: string, taskId: string) =>
  db.deploymentTask.findMany({
    where: { workspaceId, taskId, deployment: { status: 'SUCCEEDED' } },
    select: { deployment: { select: { id: true, commitSha: true, finishedAt: true, project: { select: { name: true } }, environment: { select: { name: true, isProduction: true } } } } },
  });

/** Each time a task entered the sprint. While the sprint runs, a finished or canceled task already counts as it will at completion. Memberships that ended before the sprint started have neither origin nor outcome and never counted. */
export const flow = (db: Db, workspaceId: string, sprintId: string) => db.$queryRaw<{ id: string; key: string; title: string; origin: SprintOrigin; end: FlowEnd }[]>`
  SELECT t.id, p.key || '-' || t.number AS key, t.title, m.origin::text AS origin, coalesce(m.outcome::text, CASE t.status WHEN 'DONE' THEN 'COMPLETED' WHEN 'CANCELED' THEN 'DROPPED' ELSE 'OPEN' END) AS "end"
  FROM sprint_memberships m JOIN tasks t ON t.id = m.task_id JOIN projects p ON p.id = t.project_id
  WHERE m.workspace_id = ${workspaceId}::uuid AND m.sprint_id = ${sprintId}::uuid AND m.origin IS NOT NULL AND (m.outcome IS NOT NULL OR m.removed_at IS NULL)
  ORDER BY t.number, m.added_at`;

/** For each instant: what was in the sprint then, and how much of it was unfinished. Uses the latest estimate of each task. */
export const burndown = (db: Db, workspaceId: string, sprintId: string, instants: Date[]) => db.$queryRaw<{ at: Date; tasks: number; points: number; open_tasks: number; open_points: number }[]>`
  SELECT i.at, count(m.id)::int AS tasks, coalesce(sum(coalesce(m.points_at_exit, t.estimate)), 0)::int AS points,
         count(m.id) FILTER (WHERE s.status NOT IN ('DONE', 'CANCELED'))::int AS open_tasks,
         coalesce(sum(coalesce(m.points_at_exit, t.estimate)) FILTER (WHERE s.status NOT IN ('DONE', 'CANCELED')), 0)::int AS open_points
  FROM unnest(${instants}::timestamptz[]) AS i(at)
  LEFT JOIN sprint_memberships m ON m.workspace_id = ${workspaceId}::uuid AND m.sprint_id = ${sprintId}::uuid AND m.origin IS NOT NULL AND m.added_at <= i.at AND (m.removed_at IS NULL OR m.removed_at >= i.at)
  LEFT JOIN tasks t ON t.id = m.task_id
  LEFT JOIN task_status_spans s ON s.task_id = t.id AND s.entered_at <= i.at AND (s.exited_at IS NULL OR s.exited_at > i.at)
  GROUP BY i.at ORDER BY i.at`;

const live = (workspaceId: string, projectId: string | null) => Prisma.sql`
  t.workspace_id = ${workspaceId}::uuid AND t.archived_at IS NULL AND p.archived_at IS NULL AND (${projectId}::uuid IS NULL OR t.project_id = ${projectId}::uuid)`;

export interface Finished { id: string; key: string; title: string; completed_at: Date; hours: number | null; in_status: Partial<Record<TaskStatus, number>> | null }
/** Tasks finished in the period with their cycle time (first "In progress" to last "Done") and their hours in each status before that. */
export const finished = (db: Db, workspaceId: string, projectId: string | null, from: Date, until: Date) => db.$queryRaw<Finished[]>`
  SELECT t.id, p.key || '-' || t.number AS key, t.title, t.completed_at,
         (extract(epoch FROM last_done.at - started.at) / 3600)::float8 AS hours,
         (SELECT jsonb_object_agg(x.status, x.hours) FROM (
            SELECT s.status, sum(extract(epoch FROM s.exited_at - s.entered_at) / 3600)::float8 AS hours FROM task_status_spans s
            WHERE s.task_id = t.id AND s.exited_at <= last_done.at GROUP BY s.status) x) AS in_status
  FROM tasks t JOIN projects p ON p.id = t.project_id
  LEFT JOIN LATERAL (SELECT max(s.entered_at) AS at FROM task_status_spans s WHERE s.task_id = t.id AND s.status = 'DONE') last_done ON true
  LEFT JOIN LATERAL (SELECT min(s.entered_at) AS at FROM task_status_spans s WHERE s.task_id = t.id AND s.status = 'IN_PROGRESS') started ON true
  WHERE ${live(workspaceId, projectId)} AND t.status = 'DONE' AND t.completed_at >= ${from} AND t.completed_at < ${until}`;

export const waiting = (db: Db, workspaceId: string, projectId: string | null, take: number) => db.$queryRaw<{ id: string; key: string; title: string; status: TaskStatus; since: Date; assignee_id: string | null; assignee_name: string | null }[]>`
  SELECT t.id, p.key || '-' || t.number AS key, t.title, t.status::text AS status, s.entered_at AS since, u.id AS assignee_id, u.name AS assignee_name
  FROM tasks t JOIN projects p ON p.id = t.project_id JOIN task_status_spans s ON s.task_id = t.id AND s.exited_at IS NULL LEFT JOIN users u ON u.id = t.assignee_id
  WHERE ${live(workspaceId, projectId)} AND s.status IN ('IN_PROGRESS', 'IN_REVIEW') ORDER BY s.entered_at, t.id LIMIT ${take}`;

export const finishedByType = (db: Db, workspaceId: string, projectId: string | null, from: Date, until: Date) => db.$queryRaw<{ type: TaskType; count: number }[]>`
  SELECT t.type::text AS type, count(*)::int AS count FROM tasks t JOIN projects p ON p.id = t.project_id
  WHERE ${live(workspaceId, projectId)} AND t.completed_at >= ${from} AND t.completed_at < ${until} GROUP BY t.type ORDER BY 2 DESC, 1`;
export const openByAssignee = (db: Db, workspaceId: string, projectId: string | null) => db.$queryRaw<{ id: string | null; name: string | null; count: number }[]>`
  SELECT u.id, u.name, count(*)::int AS count FROM tasks t JOIN projects p ON p.id = t.project_id LEFT JOIN users u ON u.id = t.assignee_id
  WHERE ${live(workspaceId, projectId)} AND t.status NOT IN ('DONE', 'CANCELED') GROUP BY u.id, u.name ORDER BY u.name NULLS LAST`;
