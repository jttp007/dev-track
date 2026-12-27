-- The analytics database. Everything in it can be deleted and built again from the application's database.
CREATE SCHEMA IF NOT EXISTS raw;
CREATE SCHEMA IF NOT EXISTS staging;
CREATE SCHEMA IF NOT EXISTS marts;
CREATE SCHEMA IF NOT EXISTS etl;

-- raw: unchanged copies. A row is written again only when something in it is different.
CREATE TABLE IF NOT EXISTS raw.workspaces (id uuid PRIMARY KEY, time_zone text NOT NULL, updated_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS raw.teams (id uuid PRIMARY KEY, workspace_id uuid NOT NULL, name text NOT NULL, archived_at timestamptz, updated_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS raw.projects (id uuid PRIMARY KEY, workspace_id uuid NOT NULL, team_id uuid, key text NOT NULL, name text NOT NULL, status text NOT NULL, archived_at timestamptz, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS raw.sprints (id uuid PRIMARY KEY, workspace_id uuid NOT NULL, project_id uuid NOT NULL, name text NOT NULL, state text NOT NULL, starts_on date NOT NULL, ends_on date NOT NULL, started_at timestamptz, completed_at timestamptz, archived_at timestamptz, updated_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS raw.sprint_memberships (id uuid PRIMARY KEY, workspace_id uuid NOT NULL, sprint_id uuid NOT NULL, task_id uuid NOT NULL, origin text, outcome text, points_at_entry int, points_at_exit int, added_at timestamptz NOT NULL, removed_at timestamptz, updated_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS raw.tasks (id uuid PRIMARY KEY, workspace_id uuid NOT NULL, project_id uuid NOT NULL, number int NOT NULL, type text NOT NULL, status text NOT NULL, priority text NOT NULL, estimate int, completed_at timestamptz, archived_at timestamptz, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS raw.status_events (id uuid PRIMARY KEY, seq bigint NOT NULL, workspace_id uuid NOT NULL, task_id uuid NOT NULL, status text NOT NULL, occurred_at timestamptz NOT NULL);
CREATE INDEX IF NOT EXISTS status_events_task ON raw.status_events (task_id, seq);
CREATE TABLE IF NOT EXISTS raw.environments (id uuid PRIMARY KEY, workspace_id uuid NOT NULL, project_id uuid NOT NULL, name text NOT NULL, is_production boolean NOT NULL);
CREATE TABLE IF NOT EXISTS raw.deployments (id uuid PRIMARY KEY, workspace_id uuid NOT NULL, project_id uuid NOT NULL, environment_id uuid NOT NULL, status text NOT NULL, started_at timestamptz NOT NULL, finished_at timestamptz, failure_detected_at timestamptz, recovered_at timestamptz, updated_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS raw.deployment_commits (deployment_id uuid NOT NULL, sha text NOT NULL, committed_at timestamptz NOT NULL, PRIMARY KEY (deployment_id, sha));

-- marts: what people and the application read. Each row carries its workspace. Dates are local dates of the workspace.
CREATE TABLE IF NOT EXISTS marts.dim_project (project_id uuid PRIMARY KEY, workspace_id uuid NOT NULL, team_id uuid, team_name text, key text NOT NULL, name text NOT NULL, status text NOT NULL);
CREATE INDEX IF NOT EXISTS dim_project_workspace ON marts.dim_project (workspace_id);
CREATE TABLE IF NOT EXISTS marts.fct_task_flow (
  task_id uuid PRIMARY KEY, workspace_id uuid NOT NULL, project_id uuid NOT NULL, task_key text NOT NULL, type text NOT NULL, status text NOT NULL, estimate int, created_on date NOT NULL,
  -- Only finished tasks have the values below. cycle_hours is empty when the task was never in progress.
  completed_on date, cycle_hours float8, backlog_hours float8, todo_hours float8, in_progress_hours float8, in_review_hours float8
);
CREATE INDEX IF NOT EXISTS fct_task_flow_completed ON marts.fct_task_flow (project_id, completed_on);
CREATE TABLE IF NOT EXISTS marts.fct_sprint (
  sprint_id uuid PRIMARY KEY, workspace_id uuid NOT NULL, project_id uuid NOT NULL, name text NOT NULL, state text NOT NULL, starts_on date NOT NULL, ends_on date NOT NULL, completed_on date,
  planned int NOT NULL, carried_over int NOT NULL, added_later int NOT NULL, completed int NOT NULL, spilled int NOT NULL, dropped int NOT NULL, still_open int NOT NULL, planned_points int NOT NULL, completed_points int NOT NULL
);
CREATE INDEX IF NOT EXISTS fct_sprint_completed ON marts.fct_sprint (project_id, completed_on);
CREATE TABLE IF NOT EXISTS marts.fct_deployment (deployment_id uuid PRIMARY KEY, workspace_id uuid NOT NULL, project_id uuid NOT NULL, status text NOT NULL, finished_on date NOT NULL, caused_failure boolean NOT NULL, restore_hours float8);
CREATE INDEX IF NOT EXISTS fct_deployment_finished ON marts.fct_deployment (project_id, finished_on);
CREATE TABLE IF NOT EXISTS marts.fct_released_commit (project_id uuid NOT NULL, sha text NOT NULL, workspace_id uuid NOT NULL, released_on date NOT NULL, lead_hours float8 NOT NULL, PRIMARY KEY (project_id, sha));
CREATE INDEX IF NOT EXISTS fct_released_commit_day ON marts.fct_released_commit (project_id, released_on);
CREATE TABLE IF NOT EXISTS marts.fct_project_daily (project_id uuid NOT NULL, date date NOT NULL, workspace_id uuid NOT NULL, created int NOT NULL, finished int NOT NULL, finished_points int NOT NULL, open_at_end int NOT NULL, PRIMARY KEY (project_id, date));
-- One row: how old the numbers are.
CREATE TABLE IF NOT EXISTS marts.refresh (only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row), extracted_at timestamptz NOT NULL);

CREATE TABLE IF NOT EXISTS etl.watermark (only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row), extracted_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS etl.runs (run_id text NOT NULL, step text NOT NULL, started_at timestamptz NOT NULL, finished_at timestamptz NOT NULL, succeeded boolean NOT NULL, detail jsonb NOT NULL, PRIMARY KEY (run_id, step));
