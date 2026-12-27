# Milestone 5: a small data platform

## What was built

An hourly pipeline in Airflow that copies changed rows from the application's database, builds tables for analysis, checks them and publishes them. The Analytics page reads these tables, with filters for project, team and period. Metabase has two dashboards that a script restores from files.

## Why it is built this way

**Analysis gets its own database.** A heavy question cannot slow down people who work, and somebody who writes SQL in Metabase cannot reach a password hash. The extraction role may read a list of columns, and nothing else.

**Read a little of the past again.** `updated_at` is written when a change starts, but the change becomes visible only when its transaction ends. A pipeline that continues exactly where it stopped would miss a slow transaction for good. Ten minutes of overlap find it. Reading a row twice is harmless, because rows are matched by their key.

**One picture of all tables.** The extraction reads everything in one `REPEATABLE READ` transaction. Without it, a task could arrive without its project, and a check would fail for no real reason.

**Everything or nothing.** Building, checking and publishing are one transaction. If a check finds a problem, the page keeps yesterday's correct numbers instead of today's wrong ones.

**Airflow only knows the order.** The DAG has two steps and no logic. The pipeline is a normal Python module, so it can be tested in three seconds without a scheduler.

**Medians cannot be added up.** The median of a month is not the median of its weekly medians. The marts therefore keep one row for each task and commit, and the median is calculated for the period that somebody asks for.

## Concepts demonstrated

| Concept | Where to see it |
| --- | --- |
| Watermark, overlap, idempotent upsert | `data/etl/pipeline.py` |
| Layers: raw, staging, marts | `data/setup/warehouse.sql`, `data/sql/` |
| Data checks that stop a run | `data/sql/3_checks.sql` |
| Running total instead of a join over every day | `fct_project_daily` in `data/sql/2_marts.sql` |
| `GROUPING SETS`: periods and total in one query | `apps/api/src/modules/analytics/repository.ts` |
| Rights for single columns | `data/setup/source-access.sql` |
| Two implementations of one definition, compared by a test | `apps/api/test/analytics.test.ts` |

**Exercise.** With `npm run data:up` running, change `raw.tasks` by hand (`UPDATE raw.tasks SET status = 'CANCELED' WHERE status = 'DONE'` in `devtrack_analytics`) and start the DAG at http://localhost:8088. The second step fails and names the broken rule, and the Analytics page still shows the correct numbers. Start it again with `full` to repair the copy.

## Measured

| Exercise | Result |
| --- | --- |
| Complete copy of the demonstration data (843 rows), then build and check | Less than 0.2 s |
| The same hour twice; 90 days again; everything again | Identical marts, compared by checksum |
| Data broken on purpose | Run failed, marts unchanged |
| Memory | Airflow about 1 GB, Metabase about 1.6 GB |

## What went wrong, and what it taught

- **My own calculation was wrong, not the SQL.** The expected number of open tasks forgot two tasks that were created on a Sunday. Working out values by hand is worth it, but a difference can be a mistake on either side.
- **Metabase can save its dashboards as files only in the paid edition.** A script creates them through the API instead. It runs each query once, and found one that did not work before anybody opened the dashboard.
- **A reset of the application's data needs a reset of the pipeline's memory.** The demonstration data has old dates, so a pipeline that remembers "read until today" would never see it. This was found while planning, before it could happen: `npm run db:reset` empties the analytics database too.

## What remains limited

- The data is up to one hour old. The page says how old.
- `airflow standalone` runs all parts in one container and has no sign-in. That is fine on one computer only.
- People in Metabase see all workspaces. It is a tool for the operator, not for customers.
- The Kubernetes setup has no pipeline, so the Analytics page there says that it is not available.
