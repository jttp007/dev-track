# Roadmap

Status: the owner approved the design on 2026-12-27 and asked for Milestones 1 to 6 in order. A ticked criterion was checked, and the milestone's [learning note](learning/) says how.

## Dependencies

```mermaid
flowchart LR
  M0["M0<br/>Planning"] --> M1["M1<br/>Full-stack application"]
  M1 --> M2["M2<br/>Backend engineering"]
  M2 --> M3["M3<br/>DevOps"]
  M2 --> M4["M4<br/>Traceability"]
  M3 -- "deployments" --> M4
  M3 -- "deployments" --> M5["M5<br/>Data engineering"]
  M4 -- "status history" --> M5
  M5 -- "metrics" --> M6["M6<br/>AI engineering"]
  M4 -- "history" --> M6
  M2 -- "events and jobs" --> M6
```

The order is a straight line, M0 to M6. The one real alternative is to build the parts of M4 that do not need deployments before M3.

**Two parts of the brief overlap.** M1 asks for activity history and M4 for traceability. The split is: M1 records every change with its actor and time and shows a simple feed; M4 turns that record into timelines, time in status, and links from tasks to deployments.

## Every milestone also requires

- Lint, type check and all tests pass, with the commands and results reported.
- Every new visible control works. Every number comes from application data. Demonstration data is labelled.
- A test proves that a member of one workspace cannot read or change another workspace's new records.
- New pages work at 375, 768 and 1280 px, with the keyboard only, and with no serious or critical axe findings.
- Migrations run on an empty database and on the previous milestone's seeded database.
- `docs/learning/milestone-N.md` covers what was built, why, the concepts shown, how the parts communicate, how to run and test it, and what is still limited.

## M0: Architecture and planning

- [x] The ten requested topics are documented and linked from the README.
- [x] Each significant choice has a decision record with alternatives.
- [x] The owner approves the design, or the changes they ask for are made.

## M1: Full-stack application

Built in six steps, each usable on its own:

| Step | Delivers |
| --- | --- |
| 1.1 | Repository setup, PostgreSQL with separate migration and application roles, sign-up and sign-in, workspaces, application shell |
| 1.2 | Members, roles, invitations, teams |
| 1.3 | Projects, milestones, tasks, comments, activity events |
| 1.4 | Kanban board |
| 1.5 | Sprints: planning, start, completion |
| 1.6 | Overview, search, demonstration data, accessibility pass |

Acceptance criteria:

- [ ] On a clean clone, the documented commands lead to a running application with seeded data.
- [x] A new user can sign up, create a workspace, and invite a second person with a link. That person can join. Each role can do exactly what the role table allows.
- [x] A user can create a project with a team, milestone and tasks, then assign, comment on, filter and archive tasks.
- [x] A card moved by mouse, keyboard or menu keeps its place after a reload. Two people editing the same version of a task get one success and one conflict message, and no text is lost.
- [x] Starting a sprint fixes its planned scope. A task added later is marked as such. Completing the sprint asks where unfinished tasks go and records the outcome of each. The velocity shown matches a sprint calculated by hand.
- [x] Every event type listed for M1 in the [data model](data-model.md#activity-events) is written with the correct actor, time and old and new values. If the change fails, no event remains. The application's database role cannot change or delete an event.
- [x] Search finds tasks by key, title and description, projects by name, and tasks by comment text.
- [x] Each Overview number equals the number of records in the list it opens.
- [x] With 10,000 tasks in one project, response times for the board, task list and Overview are measured and recorded ([results](learning/milestone-1.md#measured)).

## M2: Backend engineering

Real features: assignment and mention notifications, invitation and reminder emails, project status reports built in the background, and a cached Overview.

- [x] Assigning a task gives the assignee an in-app notification and an email in Mailpit. Changing your own assignment does not notify you. Mentioning a member in a comment notifies that member.
- [x] With RabbitMQ stopped, users can still change tasks. After a restart, all pending events are delivered.
- [x] Delivering the same message twice creates one notification.
- [x] If the worker is killed after saving a notification but before adding the email job, the email is still sent after a restart.
- [x] An invitation email contains a working link, and no token appears in events, jobs or logs.
- [x] A job that keeps failing is retried with growing delays, then kept as failed. A documented command retries it.
- [x] Two independent consumers use the events: notifications and cache invalidation. Stopping one does not delay the other.
- [x] With Redis stopped, the Overview still loads, only slower. The cache's effect is measured before and after ([results](learning/milestone-2.md#measured)).
- [x] The due-date reminder runs once a day in the workspace's time zone, even with two workers.
- [x] One request ID finds the related log lines in the API, relay, consumer and job.
- [x] `/docs` shows the OpenAPI document. A test checks real responses against it.

## M3: DevOps

- [x] One command starts the whole application from images in Compose. Another deploys it to minikube.
- [x] Containers run without root, and images are scanned in CI. Known high findings are fixed or listed with a reason.
- [ ] CI runs lint, types, tests, builds and migration checks on each pull request, and publishes images from `main`. **Blocked:** the workflow is written and checked with `actionlint`, but GitHub started none of its jobs on the first push (2026-12-27). The billing of the GitHub account must be settled first.
- [x] A rollout of a broken version stops by itself, the previous version keeps serving, and rolling back is documented and tried.
- [x] Each deployment reports itself to DevTrack and appears on the Deployments page with steps, commits and duration. Sending the report twice shows it once. An invalid or revoked token is refused.
- [x] The four delivery metrics match values worked out by hand for a fixed set of deployments.
- [x] The Infrastructure page shows a stopped worker or broker as unhealthy within one minute.
- [x] Grafana shows request rate, errors, latency, queue depth and the age of the oldest unpublished event. One alert is made to fire on purpose.
- [x] `terraform apply` creates the local platform pieces, and a second run changes nothing.
- [ ] The hosted configuration passes `validate` and `plan`, and is applied only if the owner approves the cost. **Blocked:** it needs the owner's choice of a provider (decision 6).
- [x] A database backup is restored into an empty database and the application runs on it.
- [x] Local and hosted deployment procedures are documented. The local one was followed from start to finish; the hosted one says which steps have not been tried.

## M4: Project traceability

- [x] A task's page shows its full history in order: status, assignee, sprint and milestone changes, comments and deployments, with who and when.
- [x] The activity view filters by project, person, event type and date, and the filter is kept in the URL.
- [x] Deployments list the tasks they delivered, found through task keys in commit messages.
- [x] Time in each status equals hand-calculated values, including for reopened tasks.
- [x] Deleting the status spans and rebuilding them gives identical rows. Shuffled and repeated events give the same result.
- [x] Work done in M1 to M3 appears in the history without manual repair.
- [x] In the sprint flow chart, tasks in equal tasks out plus tasks still open, and each group opens its list of tasks.
- [x] Work distribution by type and by assignee equals the task lists it opens.
- [x] The sprint page shows a burndown calculated from the recorded history.

## M5: Data engineering

- [x] An hourly DAG extracts, transforms and checks the data. Running it twice for the same hour changes nothing.
- [x] Reading the last 90 days again repairs damaged copies and gives the same marts as a complete reload.
- [x] A row that commits late, inside the overlap, is still picked up.
- [x] If a data check fails, the run stops and the previous marts stay available.
- [x] Throughput, cycle time and the four delivery metrics agree between the application and the marts.
- [x] The extraction role is refused when it reads password hashes, sessions or comment text.
- [x] The Analytics page filters by date, project and team, and shows when data was last refreshed.
- [x] Metabase has one dashboard for project flow and one for delivery, restored from files in the repository.

## M6: AI engineering

- [x] All automated tests run without a key and without network access: they use the built-in rules, a scripted provider that misbehaves on purpose, and a local stand-in for the Messages API.
- [x] An answer cites the records it used. Each citation opens the record or the page with the number, and the server drops any statement whose source was not read for this answer.
- [x] Every number in an answer comes from the same query as the matching page. A test opens the page behind each link and compares.
- [x] Questions without supporting data get no facts, and the answer says what is missing. A fixed set of such questions checks this.
- [x] A question in one workspace never retrieves another workspace's text, even when that text is the best match.
- [x] A record that contains instructions to the assistant does not change what it may show, and the assistant has no tool that writes data.
- [x] Summaries of progress and explanations of releases link to tasks, sprints and deployments.
- [x] Retrieval quality is measured on a fixed set of questions, and the result is recorded in the [learning note](learning/milestone-6.md).
- [x] Each workspace has a daily token limit. When it is reached, or the provider is down, the rest of the application is unaffected.
- [x] Edited or deleted text disappears from retrieval after the next index run. Deleted text disappears at once.
- [ ] A real language model answers. **Blocked:** it needs an Anthropic account and the owner's consent to its cost. The adapter is written and tested against the stand-in only.

## Decisions for the owner

The owner approved these with the design.

| # | Decision | Proposal |
| --- | --- | --- |
| 1 | Sign-in is not in the brief, but workspaces and recorded actors need it | Email and password with server-side sessions, in M1 |
| 2 | Versions held back from the newest | TypeScript 6.0.3, Prisma 7.10.1, PostgreSQL 18 |
| 3 | Task statuses | One fixed list for all projects |
| 4 | Sprints | Belong to one project, with one active sprint at a time |

Can wait:

| # | Decision | Needed by | Proposal |
| --- | --- | --- | --- |
| 5 | GitHub repository, public or private | M3 | Decided on 2026-12-27: private, `jttp007/dev-track` |
| 6 | Hosting provider and monthly budget | M3 | Run on minikube; write the hosted configuration without applying it |
| 7 | AI placement | M6 | TypeScript, inside the application |
| 8 | Whether to use Claude, and the budget | M6 | Built-in rules until you choose. Embeddings are calculated locally |

## Not planned

Custom task columns, subtasks, task dependencies, labels, file attachments, time tracking, live board updates, single sign-on, two-factor sign-in, billing, a light theme, and translations. Two-factor sign-in and password reset by email should come before any use by people outside the project.
