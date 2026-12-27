-- Built completely from raw each time. Readers see the previous version until the transaction ends.
-- DELETE and not TRUNCATE: a TRUNCATE would make them wait.
DELETE FROM marts.dim_project;
INSERT INTO marts.dim_project SELECT id, workspace_id, team_id, team_name, key, name, status FROM staging.projects;

DELETE FROM marts.fct_task_flow;
INSERT INTO marts.fct_task_flow
SELECT t.id, t.workspace_id, t.project_id, t.task_key, t.type, t.status, t.estimate, t.created_on, t.completed_on,
       extract(epoch FROM f.last_done - f.first_started) / 3600, h.backlog, h.todo, h.in_progress, h.in_review
FROM staging.tasks t
LEFT JOIN (
  SELECT task_id, max(entered_at) FILTER (WHERE status = 'DONE') AS last_done, min(entered_at) FILTER (WHERE status = 'IN_PROGRESS') AS first_started
  FROM staging.status_spans GROUP BY task_id
) f ON f.task_id = t.id AND t.status = 'DONE'
LEFT JOIN LATERAL (
  SELECT sum(hours) FILTER (WHERE s.status = 'BACKLOG') AS backlog, sum(hours) FILTER (WHERE s.status = 'TODO') AS todo,
         sum(hours) FILTER (WHERE s.status = 'IN_PROGRESS') AS in_progress, sum(hours) FILTER (WHERE s.status = 'IN_REVIEW') AS in_review
  FROM (SELECT status, extract(epoch FROM exited_at - entered_at) / 3600 AS hours FROM staging.status_spans WHERE task_id = t.id AND exited_at <= f.last_done) s
) h ON true;

DELETE FROM marts.fct_sprint;
INSERT INTO marts.fct_sprint
SELECT s.id, s.workspace_id, s.project_id, s.name, s.state, s.starts_on, s.ends_on, (s.completed_at AT TIME ZONE p.time_zone)::date,
       count(*) FILTER (WHERE m.origin = 'PLANNED'), count(*) FILTER (WHERE m.origin = 'CARRIED_OVER'), count(*) FILTER (WHERE m.origin = 'ADDED_LATER'),
       count(*) FILTER (WHERE m.outcome = 'COMPLETED'), count(*) FILTER (WHERE m.outcome = 'SPILLED'), count(*) FILTER (WHERE m.outcome = 'DROPPED'), count(*) FILTER (WHERE m.outcome IS NULL AND m.id IS NOT NULL),
       coalesce(sum(m.points_at_entry) FILTER (WHERE m.origin IN ('PLANNED', 'CARRIED_OVER')), 0), coalesce(sum(m.points_at_exit) FILTER (WHERE m.outcome = 'COMPLETED'), 0)
FROM raw.sprints s JOIN staging.projects p ON p.id = s.project_id
LEFT JOIN raw.sprint_memberships m ON m.sprint_id = s.id AND m.origin IS NOT NULL AND (m.outcome IS NOT NULL OR m.removed_at IS NULL)
WHERE s.started_at IS NOT NULL AND s.archived_at IS NULL
GROUP BY s.id, p.time_zone;

DELETE FROM marts.fct_deployment;
INSERT INTO marts.fct_deployment
SELECT id, workspace_id, project_id, status, (finished_at AT TIME ZONE time_zone)::date, status = 'SUCCEEDED' AND failure_detected_at IS NOT NULL,
       CASE WHEN status = 'SUCCEEDED' THEN extract(epoch FROM recovered_at - failure_detected_at) / 3600 END
FROM staging.production_deployments;

DELETE FROM marts.fct_released_commit;
INSERT INTO marts.fct_released_commit
SELECT DISTINCT ON (d.project_id, c.sha) d.project_id, c.sha, d.workspace_id, (d.finished_at AT TIME ZONE d.time_zone)::date, extract(epoch FROM d.finished_at - c.committed_at) / 3600
FROM raw.deployment_commits c JOIN staging.production_deployments d ON d.id = c.deployment_id
WHERE d.status = 'SUCCEEDED'
ORDER BY d.project_id, c.sha, d.finished_at;

-- One row for each project and day, from the first task until today. Open work is a running total of tasks that became open minus those that stopped being open.
DELETE FROM marts.fct_project_daily;
INSERT INTO marts.fct_project_daily
WITH changes AS (
  SELECT t.project_id, (s.entered_at AT TIME ZONE t.time_zone)::date AS date, sum(CASE WHEN s.status IN ('DONE', 'CANCELED') THEN 0 ELSE 1 END - CASE WHEN s.previous IS NULL OR s.previous IN ('DONE', 'CANCELED') THEN 0 ELSE 1 END) AS open_change
  FROM staging.status_spans s JOIN staging.tasks t ON t.id = s.task_id GROUP BY 1, 2
), created AS (SELECT project_id, created_on AS date, count(*) AS n FROM staging.tasks GROUP BY 1, 2),
finished AS (SELECT project_id, completed_on AS date, count(*) AS n, coalesce(sum(estimate), 0) AS points FROM staging.tasks WHERE completed_on IS NOT NULL GROUP BY 1, 2),
days AS (
  SELECT p.id AS project_id, p.workspace_id, day::date AS date
  FROM staging.projects p JOIN (SELECT project_id, min(created_on) AS first FROM staging.tasks GROUP BY 1) f ON f.project_id = p.id,
       generate_series(f.first, (now() AT TIME ZONE p.time_zone)::date, interval '1 day') AS day
)
SELECT d.project_id, d.date, d.workspace_id, coalesce(c.n, 0), coalesce(f.n, 0), coalesce(f.points, 0), sum(coalesce(x.open_change, 0)) OVER (PARTITION BY d.project_id ORDER BY d.date)
FROM days d LEFT JOIN created c USING (project_id, date) LEFT JOIN finished f USING (project_id, date) LEFT JOIN changes x USING (project_id, date);
