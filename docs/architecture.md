# Architecture

Status: approved on 2026-12-27. The [roadmap](roadmap.md) says which milestones are built.

## 1. Requirements that shape the design

- One cohesive product, built in milestones. Each milestone must leave a working application.
- Several workspaces share one installation, so one workspace must never see another's data.
- History, metrics and AI answers all depend on knowing who changed what and when. That record has to be right from the first milestone, because it cannot be reconstructed later.
- One developer runs everything on one Windows laptop. Docker Desktop has 8.3 GB of memory there.
- Infrastructure appears only in the milestone that uses it.

Not known, and therefore not claimed: expected user numbers, data volume, availability targets, and the hosting budget. The design assumes tens of users and up to about a hundred thousand tasks. Performance is to be measured with seeded data, not assumed.

## 2. System at Milestone 6

```mermaid
flowchart LR
  browser["Browser<br/>React SPA"]
  ci["CI or deploy script"]

  subgraph app["Application"]
    web["Web<br/>static files and /api proxy"]
    api["API process<br/>Express"]
    worker["Worker process<br/>same image as API"]
  end

  subgraph state["State"]
    pg[("PostgreSQL<br/>devtrack<br/>with pgvector")]
    redis[("Redis<br/>cache and BullMQ")]
    mq[["RabbitMQ<br/>domain events"]]
  end

  subgraph data["Data platform"]
    airflow["Airflow<br/>Python and SQL"]
    wh[("PostgreSQL<br/>devtrack_analytics")]
    metabase["Metabase"]
  end

  llm["Claude, only if the operator<br/>and the workspace owner allow it"]

  browser --> web --> api
  ci -- "deployment results, ingestion token" --> api
  api --> pg
  api --> redis
  api -- "read-only marts" --> wh
  api -- "question and found records" --> llm
  worker -- "relays outbox" --> mq
  mq --> worker
  worker --> pg
  worker --> redis
  airflow -- "read-only extract" --> pg
  airflow --> wh
  metabase -- "read-only" --> wh
```

Three rules hold everywhere:

1. **PostgreSQL `devtrack` is the only source of truth.** Redis, RabbitMQ, the analytics database, the status spans and the embeddings can all be deleted and rebuilt from it.
2. **Only the API is reachable by clients.** Workspace authorization therefore lives in one codebase.
3. **Core work does not depend on optional parts.** If Redis, RabbitMQ, Airflow or the AI provider is down, people can still sign in and manage projects.

## 3. How the components communicate

| From | To | How | Why this way |
| --- | --- | --- | --- |
| Browser | API | HTTPS, JSON, same origin | The session cookie never crosses origins |
| API | PostgreSQL | Prisma, one transaction per use case | State and its activity event commit together or not at all |
| API | RabbitMQ | Never directly | Publishing after commit can lose events; the outbox cannot |
| Worker | RabbitMQ | Outbox relay with publisher confirms (M2) | At-least-once delivery of facts that already happened |
| RabbitMQ | Worker | One durable queue per consumer (M2) | Each reaction fails and retries on its own |
| Worker | BullMQ | Jobs in Redis (M2) | Retry, backoff, delay and schedules for work with one owner |
| Airflow | `devtrack` | Read-only role, incremental batch (M5) | Analytical load stays away from user queries |
| API | `devtrack_analytics` | Read-only role, marts only (M5) | Pages show the same numbers as Metabase |
| API and worker | AI providers | HTTPS through one interface (M6) | The provider can be swapped or mocked |

What happens when someone drags a task to Done, from Milestone 2:

```mermaid
sequenceDiagram
  actor U as User
  participant A as API
  participant P as PostgreSQL
  participant W as Worker
  participant R as RabbitMQ
  participant Q as BullMQ
  U->>A: POST task move (status, neighbours, version)
  A->>P: BEGIN, update task if version matches
  A->>P: insert activity event and outbox row, COMMIT
  A-->>U: 200 with the new version
  W->>P: read unpublished outbox rows
  W->>R: publish task.status_changed
  R-->>W: confirm
  W->>P: mark as published
  par one queue per consumer
    R->>W: notifications: insert notification
    W->>Q: add email job
    W-->>R: acknowledge
  and
    R->>W: cache: drop overview keys
  end
```

In Milestone 1 the sequence stops after the 200 response. The activity event is already stored, so nothing is lost by adding the rest later.

**BullMQ and RabbitMQ are not interchangeable here.** RabbitMQ carries facts ("task moved to Done") to any number of listeners that the sender does not know about. BullMQ carries instructions ("send this email") to exactly one handler. [ADR 0004](adr/0004-events-outbox-and-queues.md) explains the rule and admits that one of them would be enough at this scale.

## 4. Repository structure

Folders are created in the milestone shown, not before.

```text
dev-track/
├── AGENTS.md, CLAUDE.md, README.md
├── package.json              M1  npm workspaces, one lock file
├── compose.yaml              M1  Services; profiles app and monitoring from M3
├── apps/
│   ├── web/                  M1  React SPA
│   │   └── src/
│   │       ├── app/              router, providers, application shell
│   │       ├── components/ui/    Button, Card, Dialog, Table, Badge, charts
│   │       ├── features/         one folder per module: pages, hooks, parts
│   │       ├── lib/              API client, formatting
│   │       └── styles/           design tokens
│   └── api/                  M1  Express modular monolith
│       ├── prisma/               schema, migrations, seed
│       ├── src/
│       │   ├── server.ts         entry point 1: HTTP
│       │   ├── worker.ts         entry point 2: relay, consumers, jobs (M2)
│       │   ├── app.ts            createApp(config): middleware and routers
│       │   ├── platform/         config, database, logger, errors, auth, queues
│       │   └── modules/          see section 5
│       └── test/                 integration tests on a real PostgreSQL
├── packages/
│   └── shared/               M1  Zod request and response schemas, enums
├── e2e/                      M1  Playwright user journeys
├── infra/
│   ├── docker/               M3  Dockerfiles, nginx config
│   ├── k8s/                  M3  Kustomize base and overlays
│   ├── terraform/            M3
│   └── monitoring/           M3  Prometheus rules, Grafana dashboards
├── data/                     M5
│   ├── dags/                     Airflow DAG: only the order of the steps
│   ├── etl/                      the pipeline, also usable without Airflow
│   ├── setup/                    roles, rights and tables
│   ├── sql/                      staging, marts and checks
│   ├── metabase/                 dashboard definitions
│   └── tests/
├── .github/workflows/        M3
└── docs/                     M0  this folder
```

## 5. Application modules

Every backend module has the same three layers, and dependencies point one way:

```text
routes.ts      declares path, role, input and output schemas; calls the service
service.ts     business rules, ownership checks, the transaction, the activity event
repository.ts  Prisma queries, always given a workspaceId
```

A module may call another module's **service**. It never calls another module's repository or queries its tables. A lint rule enforces this. Reporting queries that must join many tables live in `overview`, `reports`, `insights` and `analytics`, which only read.

| Module | Owns | Milestone |
| --- | --- | --- |
| `auth` | Users, sessions, sign-up, sign-in | M1 |
| `workspaces` | Workspaces, members, roles, invitations | M1 |
| `teams` | Teams and team members | M1 |
| `projects` | Projects and milestones | M1 |
| `tasks` | Tasks, board order, comments | M1 |
| `sprints` | Sprints and sprint membership | M1 |
| `activity` | Activity events: the only writer | M1, extended in M4 |
| `search` | Workspace search across projects, tasks and comments | M1 |
| `overview` | Dashboard read queries | M1 |
| `notifications` | In-app notifications, reminders, email jobs | M2 |
| `reports` | Project status reports, built in the background | M2 |
| `deployments` | Environments, deployments, ingestion tokens | M3 |
| `system` | Health, API document, metrics, component status | M1 health, M2 document, extended in M3 |
| `insights` | Status spans, sprint flow, cycle time, work distribution | M4 |
| `analytics` | Read access to the marts | M5 |
| `assistant` | Index, retrieval, read-only tools, check of statements, providers | M6 |

### How the assistant answers

```mermaid
sequenceDiagram
  participant P as Person
  participant A as API, module assistant
  participant M as Provider (rules or Claude)
  participant S as Services and index
  P->>A: Question
  loop at most five times
    A->>M: Question and what was read so far
    M->>A: Tools to call
    A->>S: Same queries as the pages, own workspace only
    S->>A: Records and numbers, each with a source number
  end
  M->>A: FACT, SUGGESTION and MISSING lines
  A->>A: Check each line against its sources
  A->>P: Statements that passed, with links
```

The provider never touches the database, and nothing that it writes reaches a person unchecked. The two providers are interchangeable, so the same rules hold for both. Details: [ADR 0006](adr/0006-ai-assistant.md).

The frontend mirrors these names under `apps/web/src/features`. Server data lives in TanStack Query. Filters and open tabs live in the URL, so a view can be shared and reloaded. There is no global client store.

## 6. Infrastructure

### What each milestone adds

| Milestone | Added | Runs where |
| --- | --- | --- |
| M1 | PostgreSQL in Compose, with separate roles for migrations and for the application. Web and API run on the host with Node. | Laptop |
| M2 | Redis, RabbitMQ, Mailpit (a local inbox that catches email), worker process | Laptop |
| M3 | Images for web and API, GitHub Actions, Kustomize manifests, Terraform, Prometheus, Grafana | Compose profile `app`, or minikube |
| M4 | Nothing | |
| M5 | Airflow, Metabase, database `devtrack_analytics` | Laptop, profile `data` |
| M6 | pgvector, added to the same PostgreSQL version by our own small image, because the published images were older than the running database | Laptop |

### Local limits

Docker Desktop has 8.3 GB. Airflow, Metabase and a minikube cluster are not planned to run at the same time. The database, Redis, RabbitMQ and Mailpit always start and need about 270 MB together. Compose profiles start the rest only when the current work needs it, and minikube runs with the Compose stack stopped. Measured: Airflow uses about 1 GB and Metabase about 1.6 GB.

Ports 5432 and 8080 were already in use on this machine on 2026-12-27, and neighbouring projects use 5433, 3200 to 3203 and 3300. DevTrack binds to `127.0.0.1` only:

| Service | Host port | | Service | Host port |
| --- | --- | --- | --- | --- |
| Web (Vite) | 5173 | | Mailpit inbox | 8025 |
| API | 4000 | | Prometheus | 9090 |
| PostgreSQL | 5434 | | Grafana | 3031 |
| Redis | 6379 | | Airflow | 8088 |
| RabbitMQ | 5672, 15672 | | Metabase | 3030 |

### Deployment topology from Milestone 3

```mermaid
flowchart TB
  gh["GitHub Actions<br/>lint, test, build, scan"] --> ghcr["Image registry"]
  ghcr --> dep["Deploy step"]
  subgraph k8s["Kubernetes namespace: devtrack"]
    ing["Ingress"] --> webd["web Deployment"]
    ing --> apid["api Deployment"]
    mig["migrate Job"]
    wrk["worker Deployment"]
    prom["Prometheus and Grafana"]
  end
  dep --> mig --> apid
  dep --> wrk
  apid --> ext[("PostgreSQL, Redis, RabbitMQ")]
  wrk --> ext
  prom -. scrape .-> apid
  prom -. scrape .-> wrk
  dep -- "reports the result" --> apid
```

- **One image, two commands.** API and worker cannot drift apart in version.
- **Migrations run as a Job before the rollout**, with a database role that owns the tables. The running application cannot change the schema.
- **DevTrack records its own deployments.** The deploy step posts its result to the ingestion endpoint, so the Deployments page shows real data. GitHub-hosted runners cannot reach a laptop, so local deployments are reported by the local deploy script through the same endpoint.
- **Terraform** first manages the platform pieces inside minikube (namespace, memory limit, network policies), which can be applied for free. Monitoring runs in Compose, next to the application images. The hosted target is not chosen; see [ADR 0007](adr/0007-local-and-hosted-infrastructure.md).

## 7. Security baseline

| Concern | Approach |
| --- | --- |
| Sign-in | Email and password hashed with argon2id. Opaque session token in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie; the database stores only its hash |
| Cross-site requests | State-changing requests need a custom header that a cross-site form cannot send |
| Authorization | Every route declares the lowest role; one function checks it before the handler. Services check ownership. Another workspace's record answers 404, not 403 |
| Tenant isolation | `workspace_id` on every tenant table, in every query, and in composite foreign keys |
| Database | Separate roles for migrations, application, extraction and reporting |
| Machine access | Ingestion tokens belong to one project, are stored hashed, and can only write deployments |
| Input | Zod at every boundary; user text is rendered as text, never as HTML |
| Logs | Structured, with a request ID; no passwords, tokens, comment bodies or prompts |
| AI | Read-only tools, workspace filter inside the retrieval query, task and comment text treated as untrusted |

The threat model is in [security.md](security.md). It is extended before M6.

## 8. Testing

| Level | Tool | Covers |
| --- | --- | --- |
| Unit | Vitest | Rules without a database: status transitions, ordering, metric formulas |
| Integration | Vitest against a real PostgreSQL | Every endpoint, tenant isolation, concurrency, events written |
| Messaging (M2) | Real Redis and RabbitMQ | Duplicate delivery, retries, dead letters, broker down |
| End to end | Playwright with axe | Main journeys at three screen widths, keyboard use, accessibility |
| Data (M5) | pytest and SQL checks | Transformations on fixed input, reruns, agreement with the application's numbers |
| AI (M6) | Built-in rules, a provider that misbehaves on purpose, a stand-in for the Messages API | Retrieval, isolation, citations, refusals; no network and no cost |

Databases are never mocked. A mocked database would hide exactly the constraint and isolation errors that matter here.

## 9. Versions

Checked against the npm registry, Docker Hub and endoflife.date on 2026-12-27. Exact versions go in the lock file.

| Component | Version | Reason if not the newest |
| --- | --- | --- |
| Node.js | 24 LTS | 26 is newer; 24 is installed and supported until April 2028 |
| TypeScript | 6.0.3 | 7.1 is out, but `typescript-eslint` 8.77 accepts only versions below 6.1 |
| React, Vite, Tailwind CSS | 19.3, 8.4, 4.3 | |
| React Router, TanStack Query | 8.5, 5.108 | |
| Express, Zod | 5.3, 4.6 | |
| Prisma | 7.10.1 for the CLI, client and `pg` adapter | The CLI's `latest` is 8.0.1 but the client's is 7.10.1. An unpinned install mixes them |
| PostgreSQL | 18 (`postgres:18-trixie`) | 19 is out, but Airflow 3.4.1 lists support only up to 18 |
| Redis, BullMQ | 8.12, 6.9 | |
| RabbitMQ | 4.4 | |
| Kubernetes | 1.35 | Matches the installed `kubectl`; check again at M3 |
| Airflow | 3.4.1 on Python 3.13 | |
| Metabase | Current LTS release at M5 | |

Terraform runs from its Docker image, so it does not have to be installed. The PostgreSQL 18 image keeps its data under `/var/lib/postgresql`, not the older `/var/lib/postgresql/data`.

## 10. Architectural tradeoffs

| Choice | Gained | Given up | Revisit when | Record |
| --- | --- | --- | --- | --- |
| Modular monolith, not microservices | One transaction per use case, one deployable, simple debugging | Modules cannot scale or release separately | A module needs a different scaling or release rhythm, shown by measurement | [0002](adr/0002-modular-monolith-and-worker.md) |
| Single-page app, not server rendering | Clear split between frontend and REST API; static hosting | Slower first load, no search-engine pages | Public pages are needed | [0001](adr/0001-stack-and-repository.md) |
| Server-side sessions, not JWT | Instant sign-out and revocation | One indexed lookup per request | Sessions show up in latency measurements | [0003](adr/0003-authentication-and-tenancy.md) |
| Tenant checks in code and foreign keys, not row-level security | Works plainly with Prisma; the database still rejects cross-tenant links | A forgotten filter on a read is caught by tests, not by the database | Before hosting data of real customers | [0003](adr/0003-authentication-and-tenancy.md) |
| Activity log plus normal tables, not event sourcing | Simple reads and writes, full history | The two could disagree; one write path and tests prevent it | Never expected | [0004](adr/0004-events-outbox-and-queues.md) |
| Both RabbitMQ and BullMQ | Each used for what it does well; both are learned on real features | Two systems to run where one would do | The project stops being a learning project | [0004](adr/0004-events-outbox-and-queues.md) |
| Fixed task statuses, not custom columns | Comparable metrics, simpler board | Teams cannot rename or add columns | Users ask for it; map custom columns to fixed categories | [Data model](data-model.md) |
| Separate analytics database on the same server | Real extract and load, separate permissions, movable later | Up to one hour of delay; not isolated from server load | Extracts slow the application | [0005](adr/0005-analytics-boundary.md) |
| Plain SQL transformations, not dbt | Only tools from the brief; SQL stays visible | No built-in lineage or test framework | More than about 20 models | [0005](adr/0005-analytics-boundary.md) |
| AI inside the TypeScript application, not a Python service | One authorization layer, no extra service | Python's AI libraries are not at hand | Local models or heavy document processing | [0006](adr/0006-ai-assistant.md) |
| Refetch on focus, not live updates | No WebSocket infrastructure | Others' board moves appear after a refetch | People edit the same board at the same time | |
