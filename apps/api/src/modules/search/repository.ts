import type { TaskStatus } from '@devtrack/shared';
import type { Db } from '../../platform/db.ts';

export interface TaskHit { id: string; key: string; title: string; status: TaskStatus }

export const byKey = (db: Db, workspaceId: string, projectKey: string | null, number: number) => db.$queryRaw<TaskHit[]>`
  SELECT t.id, p.key || '-' || t.number AS key, t.title, t.status::text AS status
  FROM tasks t JOIN projects p ON p.id = t.project_id
  WHERE t.workspace_id = ${workspaceId}::uuid AND t.archived_at IS NULL AND p.archived_at IS NULL
    AND t.number = ${number} AND (${projectKey}::text IS NULL OR p.key = ${projectKey})
  ORDER BY t.updated_at DESC LIMIT 5`;

export const tasks = (db: Db, workspaceId: string, tsquery: string) => db.$queryRaw<TaskHit[]>`
  SELECT t.id, p.key || '-' || t.number AS key, t.title, t.status::text AS status
  FROM tasks t JOIN projects p ON p.id = t.project_id
  WHERE t.workspace_id = ${workspaceId}::uuid AND t.archived_at IS NULL AND p.archived_at IS NULL
    AND to_tsvector('simple', t.title || ' ' || t.description) @@ to_tsquery('simple', ${tsquery})
  ORDER BY ts_rank(setweight(to_tsvector('simple', t.title), 'A') || setweight(to_tsvector('simple', t.description), 'C'), to_tsquery('simple', ${tsquery})) DESC, t.updated_at DESC
  LIMIT 10`;

export const tasksByComment = (db: Db, workspaceId: string, tsquery: string) => db.$queryRaw<TaskHit[]>`
  SELECT t.id, p.key || '-' || t.number AS key, t.title, t.status::text AS status
  FROM comments c JOIN tasks t ON t.id = c.task_id JOIN projects p ON p.id = t.project_id
  WHERE c.workspace_id = ${workspaceId}::uuid AND c.deleted_at IS NULL AND t.archived_at IS NULL AND p.archived_at IS NULL
    AND to_tsvector('simple', c.body) @@ to_tsquery('simple', ${tsquery})
  GROUP BY t.id, p.key ORDER BY max(c.created_at) DESC LIMIT 5`;

export const projects = (db: Db, workspaceId: string, tsquery: string) => db.$queryRaw<{ id: string; key: string; name: string }[]>`
  SELECT id, key, name FROM projects
  WHERE workspace_id = ${workspaceId}::uuid AND archived_at IS NULL
    AND (to_tsvector('simple', name || ' ' || description) @@ to_tsquery('simple', ${tsquery}) OR lower(key) = lower(split_part(${tsquery}, ':', 1)))
  ORDER BY name LIMIT 5`;
