# Data model

The source of truth is `apps/api/prisma/schema.prisma` with its migrations. This page explains the intent, including tables that later milestones add.

## Conventions

- Primary keys are UUIDv7: sortable by time and safe to expose. People see task keys such as `DEV-42`.
- Every tenant table has `workspace_id`, `created_at` and `updated_at`. The diagrams leave these out.
- Timestamps are `timestamptz` in UTC. Dates without a time (due dates, sprint days) are `date`.
- Editable records have an integer `version` that rises with each change.
- Projects, teams, milestones, sprints and tasks are archived, not deleted. Comments are marked as deleted and their text is cleared.
- Tables are `snake_case` in the database and `camelCase` in TypeScript.

## Milestone 1: identity and work

```mermaid
erDiagram
  users ||--o{ sessions : "signs in with"
  users ||--o{ workspace_members : "belongs through"
  workspaces ||--o{ workspace_members : has
  workspaces ||--o{ invitations : issues
  workspaces ||--o{ teams : has
  teams ||--o{ team_members : has
  workspace_members ||--o{ team_members : "joins as"
  workspaces ||--o{ projects : has
  teams |o--o{ projects : owns

  users {
    uuid id PK
    text email UK "stored in lower case"
    text name
    text password_hash
    timestamptz deactivated_at
  }
  sessions {
    uuid id PK
    uuid user_id FK
    text token_hash UK
    timestamptz last_seen_at
    timestamptz expires_at
  }
  workspaces {
    uuid id PK
    text slug UK
    text name
    text time_zone
    boolean is_demo
  }
  workspace_members {
    uuid workspace_id PK
    uuid user_id PK
    enum role "OWNER ADMIN MEMBER VIEWER"
    timestamptz removed_at
  }
  invitations {
    uuid id PK
    text email
    enum role
    text token_hash UK
    timestamptz expires_at
    timestamptz accepted_at
    timestamptz revoked_at
  }
  teams {
    uuid id PK
    text name
    timestamptz archived_at
  }
  team_members {
    uuid team_id PK
    uuid user_id PK
  }
  projects {
    uuid id PK
    uuid team_id FK
    text key "unique per workspace"
    text name
    enum status "PLANNED ACTIVE ON_HOLD COMPLETED"
    int next_task_number
    date start_date
    date target_date
    timestamptz archived_at
    int version
  }
```

```mermaid
erDiagram
  projects ||--o{ milestones : has
  projects ||--o{ sprints : has
  projects ||--o{ tasks : contains
  milestones |o--o{ tasks : groups
  sprints |o--o{ tasks : "currently holds"
  sprints ||--o{ sprint_memberships : records
  tasks ||--o{ sprint_memberships : records
  tasks ||--o{ comments : has
  workspace_members |o--o{ tasks : "is assigned"
  workspace_members ||--o{ comments : writes
  projects |o--o{ activity_events : "is about"

  milestones {
    uuid id PK
    uuid project_id FK
    text name
    date due_date
    timestamptz completed_at
    timestamptz archived_at
    int version
  }
  sprints {
    uuid id PK
    uuid project_id FK
    text name
    text goal
    date starts_on
    date ends_on
    enum state "PLANNED ACTIVE COMPLETED"
    timestamptz started_at
    timestamptz completed_at
    timestamptz archived_at
    int version
  }
  tasks {
    uuid id PK
    uuid project_id FK
    int number "unique per project"
    text title
    text description
    enum type "FEATURE BUG CHORE"
    enum status "BACKLOG TODO IN_PROGRESS IN_REVIEW DONE CANCELED"
    enum priority "LOW MEDIUM HIGH URGENT"
    int estimate "points, optional"
    text rank "order in a board column, byte-wise"
    uuid assignee_id FK
    uuid milestone_id FK
    uuid sprint_id FK
    date due_date
    timestamptz completed_at
    timestamptz archived_at
    int version
  }
  sprint_memberships {
    uuid id PK
    uuid sprint_id FK
    uuid task_id FK
    enum origin "PLANNED CARRIED_OVER ADDED_LATER"
    int points_at_entry
    int points_at_exit
    timestamptz added_at
    timestamptz removed_at
    enum outcome "COMPLETED SPILLED DROPPED"
  }
  comments {
    uuid id PK
    uuid task_id FK
    uuid author_id FK
    text body
    timestamptz edited_at
    timestamptz deleted_at
  }
  activity_events {
    uuid id PK
    bigint seq UK
    uuid project_id "no foreign key"
    text type
    int schema_version
    text entity_type
    uuid entity_id "no foreign key"
    text entity_label "for example DEV-42"
    enum actor_type "USER INTEGRATION SYSTEM"
    uuid actor_id
    uuid request_id
    jsonb data
    timestamptz occurred_at
  }
```

**Why sprint membership is a table of its own.** `tasks.sprint_id` only says where a task is now. The sprint flow chart needs to know what was planned, what was added after the start, what spilled over and what was dropped. That requires the time each task entered and left. Both are written in the same transaction, and `tasks.sprint_id` always equals the task's open membership.

| Moment | What happens to the membership |
| --- | --- |
| Task added while the sprint is planned | Opened without an origin |
| Task removed before the start | Closed without an origin or outcome; it does not count in any metric |
| Sprint starts | Every open membership gets its origin: `CARRIED_OVER` if the task spilled out of the previous sprint, otherwise `PLANNED` |
| Task added to the active sprint | Opened with `ADDED_LATER` |
| Task removed from the active sprint | Closed as `DROPPED` |
| Sprint completes | Every open membership closes: `COMPLETED` for `DONE`, `DROPPED` for `CANCELED`, `SPILLED` for the rest. Spilled tasks move to the sprint the user chose, or to the backlog. A finished task's sprint is then read from its last membership |

**Why a fixed status list.** Cycle time and sprint flow compare projects with each other. Free-form columns would make "in progress" mean something different in each one.

## Later milestones

```mermaid
erDiagram
  activity_events ||--o| outbox_messages : "M2 published through"
  activity_events ||--o{ notifications : "M2 causes"
  projects ||--o{ reports : "M2 has"
  projects ||--o{ ingestion_tokens : "M3 has"
  projects ||--o{ environments : "M3 has"
  environments ||--o{ deployments : "M3 receives"
  deployments ||--o{ deployment_commits : "M3 ships"
  deployments ||--o{ deployment_tasks : "M3 delivers"
  tasks ||--o{ deployment_tasks : "M3 delivered by"
  tasks ||--o{ task_status_spans : "M4 spent time in"
  projects ||--o{ ai_chunks : "M6 indexed as"
  ai_conversations ||--o{ ai_messages : "M6 has"

  outbox_messages {
    uuid event_id PK
    timestamptz published_at
  }
  reports {
    uuid id PK
    uuid project_id FK
    uuid requested_by_id
    enum status "QUEUED RUNNING READY FAILED"
    date from_date
    date to_date
    jsonb content "a snapshot, never recalculated"
    text csv
  }
  notifications {
    uuid id PK
    uuid user_id FK
    text dedupe_key UK "event and user, or reminder key"
    text kind
    text title
    text link
    timestamptz read_at
  }
  ingestion_tokens {
    uuid id PK
    uuid project_id FK
    text name
    text token_hash UK
    timestamptz last_used_at
    timestamptz revoked_at
  }
  environments {
    uuid id PK
    uuid project_id FK
    text name "unique per project"
    boolean is_production
  }
  deployments {
    uuid id PK
    uuid project_id FK
    uuid environment_id FK
    text source
    text external_id "unique with project and source"
    text commit_sha
    text workflow_name
    text run_url
    enum status "RUNNING SUCCEEDED FAILED CANCELED"
    jsonb steps "name, result, duration"
    timestamptz started_at
    timestamptz finished_at
    timestamptz failure_detected_at
    timestamptz recovered_at
  }
  deployment_commits {
    uuid deployment_id PK
    text sha PK
    timestamptz committed_at
    text subject
  }
  task_status_spans {
    uuid task_id PK
    int position PK
    enum status
    timestamptz entered_at
    timestamptz exited_at
  }
  ai_chunks {
    uuid id PK
    uuid project_id FK
    text source_type
    uuid source_id
    int part
    text content
    text content_hash
    text embedding_model
    vector embedding
  }
  ai_conversations {
    uuid id PK
    uuid user_id FK
    text title
  }
  deployment_tasks {
    uuid deployment_id PK
    uuid task_id PK
  }
  ai_messages {
    uuid id PK
    uuid conversation_id FK
    text question
    uuid project_id
    jsonb answer
    text provider
    int tokens_in
    int tokens_out
  }
  ai_usage {
    uuid workspace_id PK
    date day PK
    int tokens
  }
```

Two existing tables also gain columns: `workspace_members.email_notifications` and `invitations.email_token_hash` in M2, and `workspaces.ai_external` (may an outside provider answer?) and `ai_daily_token_limit` in M6.

`ai_messages.answer` holds the checked statements with their sources, exactly as the page shows them. It is a picture of that moment: a source that changes later does not change an old answer. Each source keeps a link to the living record. `ai_messages.project_id` is the project that was on screen, without a foreign key, because a conversation may outlive it.

A deployment has two separate kinds of failure. `status = FAILED` means the workflow did not finish, so users were not affected. `failure_detected_at` means the release reached production and then caused a problem. Only the second counts toward the change failure rate.

## Rules the database enforces

| Rule | How |
| --- | --- |
| A record can only point to records in its own workspace | Composite foreign keys, for example `(workspace_id, project_id)` to `projects (workspace_id, id)` |
| A task's sprint and milestone belong to its project | Composite foreign keys on `(project_id, sprint_id)` and `(project_id, milestone_id)` |
| An assignee is a member of the workspace | Composite foreign key to `workspace_members`; leaving sets `removed_at`, so old references stay valid |
| One active sprint per project | Partial unique index where `state = 'ACTIVE'` |
| A task is in at most one sprint | Partial unique index on `task_id` where `removed_at IS NULL` |
| Task numbers never repeat | `projects.next_task_number` is raised in the transaction that creates the task |
| `completed_at` is set exactly when status is `DONE` | Check constraint |
| End dates do not precede start dates | Check constraints |
| Activity events are never changed or deleted by the application | Its database role may only `SELECT` and `INSERT` on that table |

Rules that need code: a workspace keeps at least one owner; a new assignee must not have left; archived projects are read-only. Check constraints and partial indexes are written by hand in the migrations because Prisma's schema does not describe all of them, and a test confirms they exist.

## Activity events

Every change that matters writes one event, in the same transaction, from Milestone 1. Milestone 4 builds the timeline and projections on top. Capture starts early because lost history cannot be recovered.

```json
{
  "type": "task.status_changed",
  "schemaVersion": 1,
  "entity": { "type": "task", "id": "0198...", "label": "DEV-42" },
  "actor": { "type": "USER", "id": "0197..." },
  "occurredAt": "2026-12-27T15:04:05.120Z",
  "data": { "from": "IN_REVIEW", "to": "DONE" }
}
```

| Milestone | Event types |
| --- | --- |
| M1 | `workspace.created`, `workspace.updated`, `member.invited`, `member.joined`, `member.role_changed`, `member.removed` |
| M1 | `team.created`, `team.updated`, `team.member_added`, `team.member_removed`, `team.archived` |
| M1 | `project.created`, `project.updated`, `project.archived`, `milestone.created`, `milestone.updated`, `milestone.completed`, `milestone.reopened`, `milestone.archived` |
| M1 | `task.created`, `task.updated`, `task.status_changed`, `task.assignee_changed`, `task.sprint_changed`, `task.milestone_changed`, `task.archived` |
| M1 | `sprint.created`, `sprint.updated`, `sprint.started`, `sprint.completed`, `sprint.archived`, `comment.added`, `comment.edited`, `comment.deleted` |
| M2 | `report.requested`, `report.ready` |
| M3 | `environment.created`, `token.created`, `token.revoked`, `deployment.started`, `deployment.finished`, `deployment.failure_reported`, `deployment.recovered` |

Reordering a card inside one column changes only `rank` and writes no event. Mentions are stored in a comment as member references, and from M2 comment events list the mentioned members' IDs. Events hold identifiers and changed values, never comment text or descriptions, so deleting a comment really removes its words. The entity and actor columns have no foreign keys, so history survives whatever happens to the record.

## Copies of data

Each copy can be rebuilt from its source.

| Copy | Source | Updated by | Allowed delay | Repair |
| --- | --- | --- | --- | --- |
| `task_status_spans` (M4) | `activity_events` | Consumer that recalculates one task's spans from all its events | Seconds | `npm run ops -- rebuild-spans` |
| Overview cache (M2) | Live queries | Dropped on events, and expires | 60 seconds | Delete the keys |
| `devtrack_analytics` (M5) | Application tables | Hourly Airflow run | One hour | Run the DAG with `since`, or with `full` |
| `ai_chunks` (M6) | Tasks, comments, milestones, sprints, projects, deployments | Event, then a job that reads the record as it is now | Seconds | `npm run ops -- reindex` |

Recalculating a task's spans from all of its events, instead of applying each event to the last result, means that duplicate or out-of-order messages cannot corrupt them. Two requests that arrive together can be saved in the other order; the running maximum of their times keeps every span from ending before it starts.

## Analytics database (Milestone 5)

| Schema | Content |
| --- | --- |
| `raw` | Unchanged copies of the extracted rows. A row is written again only when it is different |
| `staging` | Cleaned and typed views |
| `marts` | `dim_project`, `fct_task_flow`, `fct_sprint`, `fct_deployment`, `fct_released_commit`, `fct_project_daily`, and `refresh` with the time of the data |
| `etl` | Log of all runs, and the time up to which the source was read |

Password hashes, sessions, tokens, emails, titles and comment text are never extracted. The extraction role may read only the columns listed in `data/setup/source-access.sql`, and events only through a view with the changes of status.

Extraction reads rows changed since the last run **plus a 10-minute overlap**, then upserts by primary key. Without the overlap, a transaction that commits late with an earlier timestamp would be missed for good.

## Metric definitions

One definition each, used by the application, the marts, Metabase and the assistant. The test `apps/api/test/analytics.test.ts` compares the application's result with the mart's on the same data. A metric without enough data shows "Not enough data", never zero.

| Metric | Definition | From |
| --- | --- | --- |
| Overdue task | Due date before today in the workspace's time zone, and not `DONE` or `CANCELED` | M1 |
| Project progress | `DONE` tasks divided by all tasks that are not canceled or archived | M1 |
| Throughput | Tasks that entered `DONE` in the period; a task reopened and finished again counts once, at its last completion | M1 |
| Velocity | Sum of `points_at_exit` for memberships with outcome `COMPLETED` in a sprint | M1 |
| Cycle time | From first entering `IN_PROGRESS` to last entering `DONE`; median and 85th percentile | M4 |
| Sprint flow | Memberships counted by `origin` (in) and `outcome` (out). In an active sprint, a finished task already counts as completed and a canceled one as dropped; the rest is "Still open" | M4 |
| Time in status | Average hours in each status before the last finish, over all tasks finished in the period | M4 |
| Burndown | Unfinished tasks and points at the end of each day, from memberships and status spans. Uses the latest estimate, or the estimate at exit | M4 |
| Work distribution | Finished tasks by type, and open tasks by assignee | M4 |
| Deployment frequency | Successful production deployments per week | M3 |
| Lead time for changes | Commit time to the finish of the first successful production deployment containing it; median | M3 |
| Change failure rate | Successful production deployments with `failure_detected_at`, divided by all successful production deployments | M3 |
| Time to restore | `failure_detected_at` to `recovered_at`; median | M3 |

Work per person is shown as open load, to help balance work. DevTrack does not rank people by output.

## Demonstration data

The seed creates one workspace with `is_demo = true`. It calls the normal services with a controlled clock, so its history obeys the same rules as real use. The web application shows a "Demonstration data" label everywhere in that workspace. Names and projects are invented.
