# ADR 0005: Separate analytics database, batch extraction and plain SQL

- Status: accepted, 2026-12-27
- Decision owner: project owner
- Revisit: when an extract takes more than 5 minutes, an hour of delay is too much, or there are more than about 20 SQL models

## Context and problem

M5 asks for event ingestion, historical analytics, SQL transformations, Airflow and Metabase. Analytical queries read a lot of data, and Metabase lets people write their own. Neither should reach passwords or slow down the application.

## Alternatives

| Question | Chosen | Rejected |
| --- | --- | --- |
| Storage | Database `devtrack_analytics` on the same server | Schema in the application database: weaker separation, and nothing is really extracted. ClickHouse or DuckDB: one more engine without a need for it at this size |
| Ingestion | Hourly incremental batch in Airflow | RabbitMQ consumer in Python: fresher, but it still needs a batch path for backfills and repairs, so two paths to maintain |
| Transformation | SQL files run by Airflow, with SQL checks | dbt: good lineage and tests, but one more tool that the brief does not list |

## Decision

- Airflow reads changed rows through a read-only role, with a 10-minute overlap, and upserts them into `raw`.
- SQL files build `staging` and `marts` completely each time. Building, checking and publishing happen in one transaction: readers see the old marts until it ends, and a failed check undoes everything.
- Metabase and the API read `marts` through read-only roles.
- Overview, Deployments and Insights keep reading live application data. Only the Analytics page uses the marts, and it shows their age.
- Airflow and Metabase keep their own settings in separate databases on the same server.

## Consequences

- **Good:** reports cannot change application data. The analytics database can be rebuilt at any time, or moved to another server by changing a connection string.
- **Bad:** up to an hour of delay. The same server still shares its processor and memory.
- **Risk:** some metrics exist twice, in TypeScript for live pages and in SQL for the marts. The [metric definitions](../data-model.md#metric-definitions) are shared, and a test compares both results.
- **Security:** the extraction role has access only to listed tables and columns, without credentials, emails or comment text.
- **Operations:** Airflow is the heaviest part of the local setup and runs only in the `data` profile.
- **Marts and `raw` copy the same rows.** Status spans are calculated a second time from the events, instead of copying the application's result, so that a comparison means something.
- **Verification:** the rerun, backfill and comparison criteria of M5.
