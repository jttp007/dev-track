# ADR 0004: Activity events, the outbox, and the roles of RabbitMQ and BullMQ

- Status: accepted, 2026-12-27. Points 3 and 4 were simplified while building Milestone 2; the text below is what runs
- Decision owner: project owner
- Revisit: when the outbox delay exceeds a few seconds, or when event types need independent versions

## Context and problem

Four features need to know what changed: the activity feed, notifications, analytics and the assistant. If each recorded changes in its own way, they would disagree. The brief also asks for both BullMQ and RabbitMQ, which can do similar work, so each needs a clear purpose.

## Alternatives

| Question | Chosen | Rejected |
| --- | --- | --- |
| Recording changes | One activity event in the same transaction as the change | Database triggers: do not know the user or the intent. Event sourcing: every read needs a projection. Starting in M4: earlier history would be missing |
| Publishing | Outbox table and a relay | Publishing directly after commit: a crash in between loses the event. Reading PostgreSQL's log: more to operate |
| Reactions | RabbitMQ topic exchange, one queue per consumer | BullMQ only: the sender would have to know every receiver. PostgreSQL `LISTEN`: messages are lost while a listener is offline |
| Work | BullMQ | RabbitMQ only: delayed retries and schedules have to be built by hand |

## Decision

1. **Record (M1).** The `activity` module writes one event with every change. The application's database role cannot update or delete events.
2. **Publish (M2).** The same transaction adds an outbox row. One relay publishes at a time, held by a PostgreSQL advisory lock, so a second worker takes over only if the first stops. It publishes in order, waits for the broker's confirmation, then marks the row. It stops at the first failure instead of skipping ahead. Published rows are removed after 7 days; the event itself stays.
3. **React (M2).** Each consumer has a durable queue and a dead-letter queue. Every consumer is written so that handling a message twice gives the same result: notifications have a unique key made of the event and the person, jobs have an ID made of the work, and dropping a cache key can be repeated. A separate table of handled events was planned and proved unnecessary. A failed message is tried five times with growing delays, then goes to the dead-letter queue. While the database is away, waiting does not count as an attempt.
4. **Work (M2).** Consumers and schedules create BullMQ jobs for slow or fragile work such as email. The consumer acknowledges the message only after the job is stored in Redis. When a message is delivered again, the database write changes nothing but the job is still added. Otherwise a crash between the two steps would lose the email. The job ID comes from the event ID, so BullMQ ignores the repeat while it still keeps the first job. Email is therefore sent at least once, and a rare duplicate is possible.
5. **Schedule (M2).** Due-date reminders come from a schedule, not from an event. Each has the key `due:{workspace}:{user}:{local date}`, stored under a unique constraint, so two workers cannot create it twice.

**The rule:** if it is a fact and the sender does not care who listens, use RabbitMQ. If it is a task that exactly one handler must finish, use BullMQ.

| Consumer | Reacts to | Milestone |
| --- | --- | --- |
| Notifications | Assignments, mentions (the event lists the mentioned members' IDs), invitations, sprint start and completion, finished reports | M2 |
| Reports | A requested project status report: adds the job that builds it | M2 |
| Cache invalidation | Every event: drops the workspace's Overview. The API also drops it directly after each change, so people see their own work at once; the consumer repeats it a moment later, which removes a copy that a slow reader stored in between | M2 |
| Status spans | Task creation and status changes | M4 |
| AI indexing | Changes to tasks, comments, sprints and deployments | M6 |

**Redis has two uses with opposite needs.** A cache may evict keys, but BullMQ loses jobs if it does. One Redis instance runs with `noeviction`, and every cache key has an expiry time, so the cache cannot grow without limit. If cache memory becomes significant, it moves to a second instance.

## Consequences

- **Good:** nothing is lost when RabbitMQ or the worker is down. New reactions need no change to existing code.
- **Bad:** at this scale one system would be enough. Having both is a deliberate learning cost: more memory, more failure cases, more to monitor.
- **Security:** events carry identifiers and changed values, not comment text. Consumers check the workspace again when they load records.
- **Operations:** watch the age of the oldest unpublished event, queue depth and dead letters. Retrying dead letters is a documented command that records who ran it.
- **Performance:** one extra insert per change in M1, two from M2. The relay looks twice a second, and an email follows a change in about 300 ms.
- **Verification:** the failure tests in the M2 acceptance criteria.
