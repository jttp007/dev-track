-- What the pipeline may read in the application's database: these columns and nothing else.
-- Titles, descriptions, comments, emails, password hashes, sessions and tokens are not in the list.
CREATE SCHEMA IF NOT EXISTS extract AUTHORIZATION devtrack_owner;

-- Events also carry text and emails, so the pipeline sees only the changes of status.
CREATE OR REPLACE VIEW extract.status_events AS
SELECT id, seq, workspace_id, entity_id AS task_id, CASE type WHEN 'task.created' THEN data->>'status' ELSE data->>'to' END AS status, occurred_at
FROM public.activity_events WHERE type IN ('task.created', 'task.status_changed');
ALTER VIEW extract.status_events OWNER TO devtrack_owner;

GRANT USAGE ON SCHEMA public, extract TO devtrack_extract;
GRANT SELECT ON extract.status_events TO devtrack_extract;
GRANT SELECT (id, time_zone, updated_at) ON workspaces TO devtrack_extract;
GRANT SELECT (id, workspace_id, name, archived_at, updated_at) ON teams TO devtrack_extract;
GRANT SELECT (id, workspace_id, team_id, key, name, status, archived_at, created_at, updated_at) ON projects TO devtrack_extract;
GRANT SELECT (id, workspace_id, project_id, name, state, starts_on, ends_on, started_at, completed_at, archived_at, updated_at) ON sprints TO devtrack_extract;
GRANT SELECT (id, workspace_id, sprint_id, task_id, origin, outcome, points_at_entry, points_at_exit, added_at, removed_at, updated_at) ON sprint_memberships TO devtrack_extract;
GRANT SELECT (id, workspace_id, project_id, number, type, status, priority, estimate, completed_at, archived_at, created_at, updated_at) ON tasks TO devtrack_extract;
GRANT SELECT (id, workspace_id, project_id, name, is_production) ON environments TO devtrack_extract;
GRANT SELECT (id, workspace_id, project_id, environment_id, status, started_at, finished_at, failure_detected_at, recovered_at, updated_at) ON deployments TO devtrack_extract;
GRANT SELECT (deployment_id, sha, committed_at) ON deployment_commits TO devtrack_extract;
