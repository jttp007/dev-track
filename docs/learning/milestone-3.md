# Milestone 3: from a working program to a running service

## What was built

Three container images, a Compose stack of the whole application, a local Kubernetes cluster with releases that report themselves to DevTrack, monitoring with alerts, a CI workflow, and a tried backup. In the application: the Deployments and Infrastructure pages, four delivery metrics, and tokens for pipelines.

## Why it is built this way

**One image, two processes.** API and worker always come from the same commit, so an event can never be written by one version and read by an incompatible one for longer than a release takes.

**Migrations are a separate job with a separate role.** The application's database role cannot change tables. If somebody takes over the API, they still cannot drop anything.

**A release is safe because of three small settings.** `maxUnavailable: 0` keeps the old copies until new ones are ready. `readinessProbe` defines "ready". `preStop: sleep 5` lets Kubernetes stop sending requests before the process stops accepting them.

**Liveness is not readiness.** Readiness asks the database; liveness does not. If liveness asked it too, a short database outage would restart every copy of the API and make things worse.

**The report is repeatable.** A pipeline that is not sure whether its report arrived sends it again. Project, source and `externalId` identify the deployment, an advisory lock puts two reports in order, and a late "running" cannot undo "failed".

**Two kinds of failure.** A workflow that fails never reached a user. A release that worked and then broke something did. Only the second counts in the change failure rate, so the metric does not punish teams whose tests catch problems.

## Concepts demonstrated

| Concept | Where to see it |
| --- | --- |
| Multi-stage build, no root, read-only files | `infra/docker/Dockerfile`, `compose.yaml` |
| Rolling update, probes, graceful stop | `infra/k8s/base/api.yaml` |
| Default deny for the network | `infra/terraform/local/main.tf` |
| Infrastructure as code that changes nothing the second time | `npm run platform:up`, twice |
| Metrics with few labels, alerts on symptoms | `platform/metrics.ts`, `infra/monitoring/prometheus/alerts.yml` |
| Heartbeat: the worker writes down what only it can see | `system/service.ts` |
| Least rights in CI, and publishing exactly what was scanned | `.github/workflows/ci.yml` |

**Exercise.** Run `docker compose stop rabbitmq`, change a task, and watch the Infrastructure page, then the alert `OutboxStuck` at http://localhost:9090/alerts. Start RabbitMQ again and see how long the recovery takes.

## Measured

| Exercise | Result |
| --- | --- |
| RabbitMQ stopped: Infrastructure page shows it | After 11 s |
| RabbitMQ stopped: alert fires | After 106 s; recovered 11 s after the restart |
| Broken version released under constant requests | 750 of 750 requests answered; it went back by itself after 90 s |
| Normal release | 1 min 20 s to 1 min 36 s |
| Backup and restore | 3 s and 7 s, identical checksums |
| Images: known high or critical findings with a fix | API 0, web 0, migrations 2, accepted with reasons |

## What went wrong, and what it taught

- **The first release crashed with "Invalid configuration: API_PORT".** Kubernetes gives every pod variables for each service, and a service called `api` creates `API_PORT=tcp://...`. It overwrote our own setting. `enableServiceLinks: false` turns this off. The strict check of the configuration at start made the cause visible in one line.
- **Network policies were accepted and ignored.** minikube's default network does not enforce them. Only a test that tried a forbidden connection could show the difference.
- **`npm ci --omit=dev` still installed the Prisma command line**, because it is an optional peer of the client. It was a quarter of a gigabyte, and the source of all findings in the image scan.
- **Every published nginx image had critical findings** that Alpine had already fixed. Using the distribution's own package solved it, and is a reminder to scan the base image too, not only our own code.
- **The first CI run failed on a test that always passed on the laptop.** The browser test looked for the label "Period", which also matches chart names such as "Open tasks at the end of each period". On the laptop the charts loaded after that step, in CI before it. Waiting for the charts first made it fail on the laptop too, and an exact label fixed it.

## What remains limited

- CI runs on `main`, but has not been tried on a pull request. Nothing is hosted: that waits for a decision of the owner.
- The cluster has one node. It cannot show node failures, load balancers or real certificates.
- Alerts are shown, not sent.
- In a failed release, web and worker of the new version run for a moment next to the old API. A new version must therefore work with the one before it.
