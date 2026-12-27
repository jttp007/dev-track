# Operations

How to run, release, watch, back up and repair DevTrack. Commands run from the root of the repository.

## Three ways to run it

| Way | Command | Address | Use it for |
| --- | --- | --- | --- |
| Development | `npm run dev` | http://localhost:5173 | Daily work, with reload |
| Images in Compose | `npm run app:up` | http://localhost:8090 | Trying the production images. Stop `npm run dev` first: both use the same database and queues |
| Local Kubernetes | `npm run platform:up`, then `npm run deploy:local` | http://localhost:8091 after `npm run cluster:open` | Practising releases. It has its own, empty database |

`npm run app:seed` adds the demonstration workspace when the database has none. `npm run app:down` stops the containers and keeps the data.

## Releasing to the local cluster

`npm run platform:up` starts minikube with Calico and applies `infra/terraform/local`: the namespace, a memory limit and the network policies. A second run changes nothing. The first run takes several minutes.

`npm run deploy:local` then:

1. builds three images, named after the commit;
2. loads them into the cluster;
3. starts PostgreSQL, Redis, RabbitMQ and Mailpit, with random passwords that exist only in the cluster;
4. runs the migrations in a job of their own. A failed migration stops the release here;
5. replaces API, worker and web one copy at a time;
6. asks the new version for a page and for the API document.

Migrations run while the old version still works, so a migration must not remove or rename what the old version uses. Remove it one release later.

### Reporting a release to DevTrack

In DevTrack, open Settings, Deployments, add an environment and create a token. Then:

```powershell
$env:DEVTRACK_URL = "http://localhost:8090"; $env:DEVTRACK_TOKEN = "dvt_..."; $env:DEVTRACK_ENVIRONMENT = "minikube"; npm run deploy:local
```

Any other pipeline can do the same with one request. `externalId` identifies the run: sending it again updates the same deployment.

```bash
curl -X POST "$DEVTRACK_URL/api/v1/ingest/deployments" -H "Authorization: Bearer $DEVTRACK_TOKEN" -H "Content-Type: application/json" -d '{
  "environment": "production", "source": "my-pipeline", "externalId": "run-42", "commitSha": "0123abc", "workflowName": "Release", "status": "SUCCEEDED",
  "startedAt": "2026-12-27T10:00:00Z", "finishedAt": "2026-12-27T10:04:00Z",
  "commits": [{ "sha": "0123abc", "committedAt": "2026-12-26T15:00:00Z", "subject": "WEB-42 Fix the export" }]
}'
```

### When a release goes wrong

A version that never becomes ready does not replace the running one: Kubernetes keeps the old copies until new ones are ready. After 90 seconds the script goes back by itself and reports the release as failed.

A version that is ready but wrong must be taken back by a person:

```powershell
kubectl --context devtrack -n devtrack rollout undo deployment/api
```

Do the same for `deployment/worker` and `deployment/web`, then record the problem and the recovery on the deployment's page. Undoing does not take back migrations.

## Watching it

`npm run monitoring:up` starts Prometheus (http://localhost:9090) and Grafana (http://localhost:3031, no sign-in) next to the Compose application. The Infrastructure page in DevTrack shows the most important part to workspace admins.

| Alert | Meaning | First look |
| --- | --- | --- |
| `TargetDown` | A process does not answer | `docker compose ps`, then its log |
| `OutboxStuck` | Events are saved but not delivered: no notifications, emails or fresh statistics. Nothing is lost | Is RabbitMQ running? Is the worker running? |
| `FailedWork` | A message or job failed five times | Read the error in the worker's log, repair the cause, then run `npm run ops` to see the commands that return the work to its queue |
| `ManyErrors` | More than 5% of requests fail | The API log, by request ID |
| `SlowRequests` | One request in twenty takes longer than a second | Grafana, then slow queries in PostgreSQL |

Alerts are shown in Prometheus and Grafana. They are not sent anywhere: there is nobody on call for a laptop.

## Analytics

| Command | What it does |
| --- | --- |
| `npm run data:up` | Creates the analytics database and its roles if they are missing, starts Airflow (http://localhost:8088) and Metabase (http://localhost:3030), and restores the dashboards. The first start takes a few minutes and needs about 3 GB of memory |
| `npm run data:run` | One run without Airflow. `-- --full` copies everything again, `-- --since 2026-10-01T00:00:00Z` reads again from that time |
| `npm run test:data` | Tests of the pipeline, on a database of their own |

Airflow has no sign-in, because the port is open on this computer only. Metabase has one account for development: `admin@example.com` with the password `devtrack-metabase-1`. Stop both with `docker compose --profile data stop airflow metabase`.

**The Analytics page shows old numbers.** Open the DAG `devtrack_hourly` in Airflow, or read `etl.runs` in `devtrack_analytics`. If `transform` failed, its error names the broken rule. Start the DAG with `full` to copy everything again. If the same rule still fails, the application's own data breaks it.

## Assistant

Without any setup, built-in rules answer. They are not a language model: they know common questions and search for everything else.

To offer Claude, give the API access to an Anthropic account that you pay for:

```
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

Then set `ASSISTANT_PROVIDER=anthropic` in `apps/api/.env` and restart. The images in Compose cannot see that sign-in: for them, set `ASSISTANT_PROVIDER` and `ANTHROPIC_API_KEY` in the shell before `npm run app:up`. The Kubernetes setup has no such setting yet. An owner must still allow it for each workspace in Settings, Assistant. The default model, `claude-opus-5-6`, requires that Anthropic keeps the data for 30 days; `ASSISTANT_MODEL` chooses another one. If a safety filter declines a question, Anthropic may answer it with another model (`fallbacks`). **This path has only been tried against a local stand-in, never against the real service.**

| Situation | What to do |
| --- | --- |
| The assistant does not find a new record | Look at the queues `Assistant index` on the Infrastructure page. `npm run ops -- reindex` compares every record with the index and repairs it |
| It answers "cannot be reached" | The API log has the reason: no key, no credit, or the service is down. Everything else keeps working |
| "This workspace has used its assistant tokens for today" | An owner can raise the limit in Settings. The count starts again at 00:00 UTC |

## Backup and restore

```powershell
npm run db:backup
```

```powershell
npm run db:restore -- .tmp/backups/devtrack-<time>.dump
```

The restore writes to a separate database, `devtrack_restored`, so a wrong file cannot damage the running one. To check it, compare a few row counts and start one API with `DATABASE_URL` pointing at it. To switch, stop API and worker, rename the two databases, and start them again. Redis and RabbitMQ need no backup: jobs are created again from the database, and unpublished events are in the outbox.

Tried on 27 December 2026 with 822 activity records: backup 3 s, restore 7 s, identical checksums for users, tasks, activity, deployments and notifications, and the API answered from the restored database. Tried again after Milestone 6: tasks and the vectors of the search index had identical checksums.

## Continuous integration

`.github/workflows/ci.yml` checks types, lint, tests, builds, migrations, browser journeys and images on each pull request. On `main` it also publishes the images it has scanned to the GitHub container registry. The file passes `actionlint`. **None of its jobs has run yet**: GitHub refuses to start them until the billing of the account is settled.

## A hosted installation

Not tried. The provider and the budget are open decisions of the owner (see the [roadmap](roadmap.md#decisions-for-the-owner)), and without a provider there is nothing that Terraform could plan. What is already true for every provider:

1. Create a managed PostgreSQL 18 with daily backups, Redis with the `noeviction` policy, RabbitMQ 4 and an SMTP account.
2. Create two database roles as in `infra/postgres/01-roles.sql`, with new passwords. Give the owner's password to the migration job only.
3. Store `DATABASE_URL`, `RABBITMQ_URL`, `REDIS_URL`, `SMTP_URL` and a random `APP_SECRET` in the provider's secret store, as a Kubernetes secret called `devtrack`.
4. Write an overlay next to `infra/k8s/local/app` with the public address in `WEB_ORIGIN`, `COOKIE_SECURE` left out, `TRUST_PROXY` set to the number of proxies, the image names of the registry, and an ingress with a certificate.
5. Apply the network policies of `infra/terraform/local`, changed for the managed services.
6. Run the migration job, then apply the overlay, in the same order as `scripts/deploy-local.mjs`.

Steps 2, 3 and 6 were tried on minikube. Steps 1, 4 and 5 were not tried.
