import type { DeliveryTrend, FlowTrend, Throughput } from '@devtrack/shared';
import { analytics } from '../../platform/analytics.ts';

/** The definitions are in docs/data-model.md; the tables are built in data/sql. Every query starts from the projects of one workspace. */
export interface Scope { workspaceId: string; projectId?: string; teamId?: string; from: string; to: string; unit: 'week' | 'month' }
const values = (s: Scope) => [s.workspaceId, s.projectId ?? null, s.teamId ?? null, s.from, s.to, s.unit];
const scope = `
  WITH p AS (
    SELECT project_id, name, team_name FROM marts.dim_project
    WHERE workspace_id = $1::uuid AND ($2::uuid IS NULL OR project_id = $2::uuid) AND ($3::uuid IS NULL OR team_id = $3::uuid)
  ), range AS (SELECT $4::date AS from_day, $5::date AS to_day, $6::text AS unit),
  period AS (SELECT generate_series(date_trunc(unit, from_day::timestamp), to_day::timestamp, ('1 ' || unit)::interval)::date AS start FROM range)`;
const startOf = (column: string) => `date_trunc($6, ${column}::timestamp)::date`;
const median = 'percentile_cont(0.5) WITHIN GROUP (ORDER BY';

export const refreshedAt = async () => (await analytics<{ extracted_at: Date }>('SELECT extracted_at FROM marts.refresh'))[0]?.extracted_at ?? null;

export const taskPeriods = (s: Scope) => analytics<Throughput['periods'][number] & { points: number }>(`${scope}, days AS (
    SELECT ${startOf('d.date')} AS start, d.*, max(d.date) OVER (PARTITION BY ${startOf('d.date')}) AS last FROM marts.fct_project_daily d JOIN p USING (project_id), range WHERE d.date BETWEEN from_day AND to_day
  )
  SELECT period.start::text, coalesce(sum(created), 0)::int AS created, coalesce(sum(finished), 0)::int AS finished, coalesce(sum(finished_points), 0)::int AS points, sum(open_at_end) FILTER (WHERE date = last)::int AS open
  FROM period LEFT JOIN days USING (start) GROUP BY period.start ORDER BY period.start`, values(s));

export const byProject = (s: Scope) => analytics<Throughput['projects'][number]>(`${scope}
  SELECT p.project_id AS id, p.name, p.team_name AS team, t.finished, t.open, t.median AS "medianHours", d.releases, d.broken AS "causedFailure"
  FROM p, range,
    LATERAL (SELECT count(*) FILTER (WHERE completed_on BETWEEN from_day AND to_day)::int AS finished, count(*) FILTER (WHERE status NOT IN ('DONE', 'CANCELED'))::int AS open,
                    ${median} cycle_hours) FILTER (WHERE completed_on BETWEEN from_day AND to_day) AS median FROM marts.fct_task_flow WHERE project_id = p.project_id) t,
    LATERAL (SELECT count(*)::int AS releases, count(*) FILTER (WHERE caused_failure)::int AS broken FROM marts.fct_deployment WHERE project_id = p.project_id AND status = 'SUCCEEDED' AND finished_on BETWEEN from_day AND to_day) d
  WHERE $6::text IS NOT NULL ORDER BY p.name`, values(s));

/** One row per period, and one with an empty start for the whole range. */
export const cycle = (s: Scope) => analytics<{ start: string | null; finished: number; measured: number; medianHours: number | null; p85Hours: number | null }>(`${scope},
  done AS (SELECT ${startOf('completed_on')} AS start, task_id, cycle_hours FROM marts.fct_task_flow JOIN p USING (project_id), range WHERE completed_on BETWEEN from_day AND to_day)
  SELECT period.start::text, count(task_id)::int AS finished, count(cycle_hours)::int AS measured, ${median} cycle_hours) AS "medianHours", percentile_cont(0.85) WITHIN GROUP (ORDER BY cycle_hours) AS "p85Hours"
  FROM period LEFT JOIN done USING (start) GROUP BY GROUPING SETS ((period.start), ()) ORDER BY period.start`, values(s));

export const lastSprints = (s: Scope, limit: number) => analytics<FlowTrend['sprints'][number]>(`${scope}
  SELECT * FROM (
    SELECT s.sprint_id AS id, s.name, p.name AS project, s.completed_on::text AS "completedOn", s.planned_points AS "plannedPoints", s.completed_points AS "completedPoints", s.spilled, s.added_later AS "addedLater"
    FROM marts.fct_sprint s JOIN p USING (project_id), range WHERE s.state = 'COMPLETED' AND s.completed_on BETWEEN from_day AND to_day AND $6::text IS NOT NULL ORDER BY s.completed_on DESC, p.name LIMIT ${limit}
  ) x ORDER BY "completedOn", project`, values(s));

export const releases = (s: Scope) => analytics<Omit<DeliveryTrend['periods'][number], 'start' | 'leadTimeHours'> & { start: string | null; restoreHours: number | null }>(`${scope},
  d AS (SELECT ${startOf('finished_on')} AS start, status, caused_failure, restore_hours FROM marts.fct_deployment JOIN p USING (project_id), range WHERE finished_on BETWEEN from_day AND to_day)
  SELECT period.start::text, count(*) FILTER (WHERE status = 'SUCCEEDED' AND NOT caused_failure)::int AS successful, count(*) FILTER (WHERE caused_failure)::int AS "causedFailure",
         count(*) FILTER (WHERE status = 'FAILED')::int AS "failedRuns", ${median} restore_hours) AS "restoreHours"
  FROM period LEFT JOIN d USING (start) GROUP BY GROUPING SETS ((period.start), ()) ORDER BY period.start`, values(s));

export const leadTimes = (s: Scope) => analytics<{ start: string | null; hours: number | null }>(`${scope},
  c AS (SELECT ${startOf('released_on')} AS start, lead_hours FROM marts.fct_released_commit JOIN p USING (project_id), range WHERE released_on BETWEEN from_day AND to_day)
  SELECT period.start::text, ${median} lead_hours) AS hours FROM period LEFT JOIN c USING (start) GROUP BY GROUPING SETS ((period.start), ()) ORDER BY period.start`, values(s));
