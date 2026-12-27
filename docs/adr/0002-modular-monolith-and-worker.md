# ADR 0002: Modular monolith with a worker process

- Status: accepted, 2026-12-27
- Decision owner: project owner
- Revisit: when a module needs a different scaling or release rhythm, shown by measurement

## Context and problem

DevTrack covers project management, deployments, analytics and AI. The brief wants many engineering concepts, but also one cohesive application. We have to decide how many services that means.

## Alternatives

| Alternative | For | Against |
| --- | --- | --- |
| One process | Simplest | From M2, slow jobs would compete with user requests |
| **Modular monolith, two processes from one image (chosen)** | One transaction per use case; jobs isolated from requests; one version to deploy | Module boundaries need discipline |
| Microservices per module | Independent scaling and release | Completing a sprint would span several services and need compensation logic. One developer would operate it all |

## Decision

`apps/api` is one codebase divided into modules. It has two entry points: `server.ts` for HTTP, and from M2 `worker.ts` for the outbox relay, event consumers and jobs. Modules call each other's services, never each other's repositories, and a lint rule enforces it.

Airflow, Metabase and monitoring are separate because they are existing products, not because DevTrack is divided.

## Consequences

- **Good:** a sprint completion that touches tasks, memberships and events is one database transaction. Tests start one application.
- **Bad:** API and worker are always released together, and one bad dependency affects both.
- **Security:** one place for authorization. Both processes use the same restricted database role.
- **Operations:** two processes to watch. Each has its own health check, and stopping the worker delays reactions but loses nothing.
- **Performance:** connection pools add up. Their total across API and worker replicas must stay below PostgreSQL's limit.
- **Verification:** the lint rule, and in M2 a test that the API works with the worker stopped.
