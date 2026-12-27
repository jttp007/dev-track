import type { Db } from '../../platform/db.ts';

/** Tasks created and finished in each local week since `from`. Archived tasks and projects are left out, as in the task list. */
export const weekly = (db: Db, workspaceId: string, projectId: string | null, timeZone: string, from: Date) => db.$queryRaw<{ week: string; created: number; finished: number }[]>`
  WITH live AS (
    SELECT t.created_at, t.completed_at FROM tasks t JOIN projects p ON p.id = t.project_id
    WHERE t.workspace_id = ${workspaceId}::uuid AND t.archived_at IS NULL AND p.archived_at IS NULL AND (${projectId}::uuid IS NULL OR t.project_id = ${projectId}::uuid)
  ), marks AS (
    SELECT created_at AS at, 1 AS created, 0 AS finished FROM live WHERE created_at >= ${from}
    UNION ALL
    SELECT completed_at, 0, 1 FROM live WHERE completed_at >= ${from}
  )
  SELECT to_char(date_trunc('week', at AT TIME ZONE ${timeZone}), 'YYYY-MM-DD') AS week, sum(created)::int AS created, sum(finished)::int AS finished
  FROM marks GROUP BY 1 ORDER BY 1`;
