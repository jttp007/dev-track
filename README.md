# DevTrack

DevTrack is a project management and engineering intelligence platform. Teams plan and track software work in it, record deployments, look at trends, and ask an assistant what happened. It is also a learning project: each engineering discipline (full stack, backend, DevOps, data, AI) adds a working part of the same product.

**Status:** Milestones 1 to 6 are built and run on one computer. It is not hosted anywhere. What is still open is listed in the [roadmap](docs/roadmap.md) and [below](#what-is-not-done).

## Start it

You need Node.js 24, Docker Desktop (about 1 GB of its memory is enough for the basic setup) and Git. Commands are the same in PowerShell and Bash.

```powershell
npm run setup
```

```powershell
npm run dev
```

`setup` installs the packages, starts PostgreSQL, Redis, RabbitMQ and a local mail inbox, creates the tables and adds demonstration data. The first run also builds a small PostgreSQL image and takes a few minutes. Then open http://localhost:5173 and sign in:

| Email | Password | Role |
| --- | --- | --- |
| `demo@example.com` | `devtrack-demo` | Owner |
| `viewer@example.com` | `devtrack-demo` | Viewer: reads everything, changes nothing |

The people, projects and results in this workspace are invented, and a banner on every page says so. A workspace that you create yourself starts empty.

## What you can do

| Area | Try this |
| --- | --- |
| Projects and tasks | Create a project, add tasks, move cards on the board with the mouse, the keyboard or the menu |
| Sprints | Plan and start a sprint, then complete it: unfinished tasks move to the next sprint or the backlog |
| Activity | Every change is recorded with person and time. A task's page shows its whole story |
| Background work | Ask for a status report in a project and get a notification when it is ready. Emails arrive at http://localhost:8025 |
| Deployments | See releases, failures and four delivery metrics. A pipeline reports its own releases with a token |
| Insights | Cycle time, waiting work, sprint flow and work by type |
| Analytics | Long-term trends from a separate database. Needs `npm run data:up` once |
| Assistant | Ask "What is overdue?" or "How are the releases of Billing doing?". Facts link to their records, and suggestions are marked |

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | API, worker and web application, with reload on change |
| `npm run lint`, `npm run typecheck` | Static checks |
| `npm test` | Tests of the API, the shared rules and the web application, with real PostgreSQL, Redis and RabbitMQ |
| `npm run test:e2e` | User journeys and all pages in a real browser at three widths, with an accessibility check. Uses the installed Edge or Chrome |
| `npm run test:data` | Tests of the data pipeline |
| `npm run build` | Production build |
| `npm run app:up` | The production images in Docker, at http://localhost:8090 |
| `npm run monitoring:up` | The same with Prometheus and Grafana |
| `npm run data:up` | Airflow and Metabase. Needs about 3 GB of memory |
| `npm run platform:up`, `npm run deploy:local` | A Kubernetes cluster on this computer, and a release to it |
| `npm run ops` | Lists the commands for repairs |
| `npm run db:reset` | Deletes the local data and adds fresh demonstration data |

Releases, monitoring, backup, repair and the optional language model are described in [Operations](docs/operations.md).

## Documents

| Document | Answers |
| --- | --- |
| [Architecture](docs/architecture.md) | What runs, how the parts talk, how the repository is laid out |
| [Data model](docs/data-model.md) | Tables, rules the database enforces, events, definitions of all metrics |
| [API conventions](docs/api-conventions.md) | URLs, errors, pagination, endpoints. The running API has its own reference at http://localhost:4000/docs |
| [UI structure](docs/ui.md) | Pages, where their data comes from, design tokens, responsive layout |
| [Operations](docs/operations.md) | Running, releasing, watching, backup and repair |
| [Security](docs/security.md) | Threats, controls and how they are tested |
| [Roadmap](docs/roadmap.md) | Acceptance criteria of each milestone, and what is blocked |
| [Decision records](docs/adr/) | Why each significant choice was made, and what was rejected |
| [Learning notes](docs/learning/) | What each milestone teaches, with exercises and measurements |

## What is not done

- **Hosting.** There is no public address. It needs a provider, a budget and an account. Images, manifests and the release were tried on a local Kubernetes cluster.
- **No continuous integration job has run yet.** The workflow is written and checked with a linter. GitHub refuses to start its jobs until the billing of the account is settled.
- **No language model has answered yet.** The assistant works with built-in rules. The connection to Claude is written and tested against a local stand-in, and needs an Anthropic account.
- **Accounts:** there is no email confirmation, password reset or second factor.
