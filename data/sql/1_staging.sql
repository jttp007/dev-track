-- Rows that count, with local dates. The rules are the ones of the live pages: archived tasks and projects are left out.
CREATE OR REPLACE VIEW staging.projects AS
SELECT p.id, p.workspace_id, p.key, p.name, p.status, p.created_at, w.time_zone, t.id AS team_id, t.name AS team_name
FROM raw.projects p JOIN raw.workspaces w ON w.id = p.workspace_id LEFT JOIN raw.teams t ON t.id = p.team_id AND t.archived_at IS NULL
WHERE p.archived_at IS NULL;

CREATE OR REPLACE VIEW staging.tasks AS
SELECT t.id, t.workspace_id, t.project_id, p.key || '-' || t.number AS task_key, t.type, t.status, t.estimate, p.time_zone,
       (t.created_at AT TIME ZONE p.time_zone)::date AS created_on, CASE WHEN t.status = 'DONE' THEN (t.completed_at AT TIME ZONE p.time_zone)::date END AS completed_on
FROM raw.tasks t JOIN staging.projects p ON p.id = t.project_id
WHERE t.archived_at IS NULL;

-- Calculated from the events and not copied from the application, so that two independent results can be compared.
CREATE OR REPLACE VIEW staging.status_spans AS
SELECT task_id, status, at AS entered_at, lead(at) OVER w AS exited_at, lag(status) OVER w AS previous
FROM (SELECT task_id, seq, status, max(occurred_at) OVER (PARTITION BY task_id ORDER BY seq) AS at FROM raw.status_events) e
WINDOW w AS (PARTITION BY task_id ORDER BY seq);

CREATE OR REPLACE VIEW staging.production_deployments AS
SELECT d.id, d.workspace_id, d.project_id, d.status, d.finished_at, d.failure_detected_at, d.recovered_at, p.time_zone
FROM raw.deployments d JOIN raw.environments e ON e.id = d.environment_id JOIN staging.projects p ON p.id = d.project_id
WHERE e.is_production AND d.finished_at IS NOT NULL;
