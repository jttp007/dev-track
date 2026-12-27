# Milestone 0: designing before building

## What was built

Only documents: architecture, data model, API conventions, UI structure, roadmap and seven decision records. There is no application code.

## Why this architecture

The most important feature of DevTrack is its memory: who changed what, and when. The feed, notifications, metrics and assistant all depend on it. So the design starts there:

1. Every change saves its event in the same transaction, from the first milestone.
2. Everything else is a copy or a reaction that can be rebuilt.
3. New infrastructure attaches to those events. Existing features do not have to be rewritten.

This is why RabbitMQ, Airflow and AI can arrive in later milestones without changing how a task is saved.

## Concepts demonstrated

| Concept | Where to see it |
| --- | --- |
| Modular monolith | [ADR 0002](../adr/0002-modular-monolith-and-worker.md): boundaries in code without boundaries in the network |
| Dual-write problem and the outbox | [ADR 0004](../adr/0004-events-outbox-and-queues.md): why "save, then publish" loses events |
| Events and jobs | The same record: facts for many listeners, tasks for one handler |
| Multi-tenancy | [Data model](../data-model.md#rules-the-database-enforces): composite foreign keys |
| Optimistic concurrency | [API conventions](../api-conventions.md#concurrent-edits): a version number instead of locks |
| Source of truth and derived data | [Data model](../data-model.md#copies-of-data): each copy has a source, a delay and a repair |
| Accessible color | [UI structure](../ui.md#design-tokens): calculated contrast changed three design rules |
| Decision records | [All seven](../adr/): what was rejected matters as much as what was chosen |

**Exercise.** Imagine the API saves a task and then publishes to RabbitMQ. List what happens if the process stops between the two steps, or if publishing works but saving is undone. Then follow the same cases through the outbox diagram in the [architecture](../architecture.md#3-how-the-components-communicate).

## How the components communicate

See [section 3 of the architecture](../architecture.md#3-how-the-components-communicate). In short: the browser talks only to the API, the API talks to PostgreSQL, and the worker spreads the news.

## How to check it

Nothing can be run yet. Read the [roadmap](../roadmap.md) and check whether each acceptance criterion describes something you could watch happen. The diagrams are Mermaid and render on GitHub.

## What remains limited

- The design has not been tested by code. Step 1.1 is the first proof.
- Capacity is unknown. There are no user numbers to plan for.
- The hosting provider, budget and AI providers are not chosen.
- Memory use of the local setup is not yet measured.
