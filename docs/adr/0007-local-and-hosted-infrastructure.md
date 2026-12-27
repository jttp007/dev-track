# ADR 0007: Compose for daily work, minikube for Kubernetes, hosting decided later

- Status: accepted, 2026-12-27; Terraform's part changed during M3
- Decision owner: project owner
- Revisit: at the start of M3, with a hosting budget

## Context and problem

The brief asks for Docker, Kubernetes, Terraform, GitHub Actions and documented hosted deployment. There is no hosting provider or budget yet. Everything runs on a laptop whose Docker engine has 8.3 GB of memory. `minikube`, `kubectl` and `helm` are installed; `terraform` is not.

## Alternatives

| Question | Chosen | Rejected |
| --- | --- | --- |
| Daily development | Node on the host, services in Compose | Kubernetes from the start: slow feedback and too early |
| Local Kubernetes | minikube, already installed | kind: equally good, but one more installation |
| Manifests | Kustomize, built into `kubectl` | A Helm chart of our own: templating that one application does not need. Helm is used only to install existing charts, such as monitoring |
| Terraform | Local platform pieces first, then a hosted target | Hosted only: costs money before anything can be practised |
| Hosting | Decide at M3 | Choosing a provider now, without a budget |

## Decision

- Compose starts PostgreSQL, Redis, RabbitMQ and Mailpit. The profiles `app`, `monitoring` and `data` add the rest. minikube gets 3.5 GB; stop what is not needed while it runs.
- PostgreSQL, Redis and RabbitMQ run inside minikube only for practice. A hosted setup should use a managed PostgreSQL.
- GitHub Actions tests, builds and publishes images. GitHub-hosted runners cannot reach the laptop, so a local script deploys to minikube. The same reporting step sends results to DevTrack in both cases.
- Terraform manages the namespace, a memory limit and the network policies inside minikube. minikube itself brings the ingress, and Prometheus and Grafana run in Compose, where they watch the application that is used every day. minikube uses Calico, because its default network accepts network policies without enforcing them. The hosted configuration waits for the choice of a provider, because Terraform can only plan against one. [operations.md](../operations.md) lists what is already decided for every provider.

## Consequences

- **Good:** every concept can be practised without spending money.
- **Bad:** a local cluster does not show real load balancers, DNS, node failures or cloud permissions. Hosted deployment stays unproven until it is applied, and the documentation will say so.
- **Security:** secrets are never committed. Local ones come from an ignored `.env` file; hosted ones from the provider's secret store.
- **Operations:** service ports are open only on `127.0.0.1`. Published addresses avoid 5432 and 8080, which are already in use.
- **Cost:** none until a hosted environment is approved.
- **Verification:** the rollout, rollback and restore exercises of M3.
