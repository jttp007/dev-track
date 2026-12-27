# API conventions

Status: in use. The endpoint table says what exists in each milestone.

## Basics

- Base path `/api/v1`. Within `v1`, changes are additive. A breaking change needs `v2` and a written migration note.
- JSON only, `camelCase` fields, ISO 8601 timestamps in UTC, `YYYY-MM-DD` for plain dates.
- Paths use plural nouns. Everything in a workspace is nested once: `/workspaces/{workspaceId}/tasks/{taskId}`. Parents beyond the workspace are filters, such as `?projectId=`.
- Zod schemas in `packages/shared` define every request and response. The API validates with them, the web app takes its types from them, and the OpenAPI document is generated from them. Read it at http://localhost:4000/docs.
- Unknown fields in a request body are rejected.

## Methods and status codes

| Request | Success | Notes |
| --- | --- | --- |
| `GET` | 200 | Never changes data |
| `POST` to a collection | 201 with the record | |
| `PATCH` | 200 with the record | Sends only changed fields plus `version` |
| `POST` to an action, such as `/sprints/{id}/start` | 200 | For changes that are more than a field edit |
| `DELETE` | 204 | Archives or marks as deleted, as the data model says |
| Work accepted for later (M2) | 202 with a status URL | Only after the work is durably stored |

## Errors

All errors use Problem Details (RFC 9457) with `Content-Type: application/problem+json`:

```json
{
  "type": "/problems/version-conflict",
  "title": "This record changed since you opened it",
  "status": 409,
  "code": "version_conflict",
  "requestId": "0198c1f2-...",
  "errors": []
}
```

| Status | `code` | When |
| --- | --- | --- |
| 400 | `invalid_request` | Malformed JSON or query |
| 401 | `unauthenticated` | No valid session or token |
| 403 | `forbidden` | Member of the workspace, but the role is too low |
| 404 | `not_found` | Missing, or in a workspace the caller does not belong to |
| 409 | `version_conflict`, `already_exists`, `invalid_transition` | Conflict with the current state |
| 415, 413 | `unsupported_media_type`, `too_large` | |
| 422 | `validation_failed` | Field errors in `errors[]`, each with `path` and `message` |
| 429 | `rate_limited` | With `Retry-After` |
| 500 | `internal_error` | Generic text; details only in the log, under the request ID |
| 503 | `unavailable` | A dependency this request needs is down |

Clients act on `code`, never on `title`.

## Authentication

- **People** use the session cookie. Requests other than `GET` also need `X-Requested-With: devtrack`.
- **Machines** use `Authorization: Bearer <ingestion token>`, accepted only by the ingestion endpoint.
- Each route declares who may use it: `public`, `user`, or the lowest workspace role. One function enforces it before the handler runs, so a new route cannot forget the check. Rules about ownership, such as editing only your own comment, are in the services.
- A test walks every route: without a session it must answer 401 unless it is on a short public list, and for another workspace's records it must answer 404.

| Action | Viewer | Member | Admin | Owner |
| --- | --- | --- | --- | --- |
| Read everything in the workspace | yes | yes | yes | yes |
| Create and edit tasks, sprints, milestones, own comments | | yes | yes | yes |
| Create and archive projects and teams, delete any comment | | | yes | yes |
| Invite and remove members, manage tokens and environments | | | yes | yes |
| Change roles, rename the workspace | | | | yes |

## Lists

- Cursor pagination: `?limit=50&cursor=...`, at most 100. The response is `{ "items": [], "nextCursor": null }`.
- The cursor is opaque and signed, and it is valid only for the same workspace, filters and sort order.
- Filters are named fields: `?status=TODO,IN_PROGRESS&assigneeId=me&due=overdue`.
- Sorting uses an allowed list: `?sort=-updatedAt`. The ID always breaks ties.
- A total is returned only where the page shows one.

## Concurrent edits

`PATCH` must include the `version` the client last read. If the record has moved on, the API changes nothing and answers 409. The web app then loads the current record and keeps the user's unsaved text.

Moving a card uses its own action and names the card above its new place (or `null` for the top), so two people can reorder different cards without conflict. Changing the status on the task page uses the normal `PATCH` and places the card at the end of its new column. Both follow the same service and write the same event.

```http
POST /api/v1/workspaces/{workspaceId}/tasks/{taskId}/move
{ "status": "IN_REVIEW", "afterTaskId": "...", "version": 7 }
```

## Safe retries

- `GET`, `DELETE` and versioned `PATCH` can be repeated without a second effect.
- Deployment ingestion is an upsert on project, source and `externalId`. Sending the same result twice leaves one deployment. A late "started" message cannot undo "finished".
- Creating a task from a form is protected in the web app by disabling the button while the request runs. A general idempotency-key mechanism is not planned, because no client retries creation automatically.

## Rate limits

Sign-in, sign-up and invitation endpoints are limited from Milestone 1, per process. Since Milestone 2 the counters are in Redis, so they hold across processes, and each person has a general limit of 600 requests per minute. If Redis is down, the general limit is skipped, while the sign-in limit falls back to the per-process counter.

## Request tracing

Each request gets a UUID, returned as `X-Request-Id`. It is written to the logs, the activity event, the published message and the job, so one user action can be followed across processes. An ID sent by a client is ignored.

## Endpoints by milestone

Paths start with `/api/v1/workspaces/{workspaceId}`, except those under `/auth` and `/me` and those marked "no prefix", which start with `/api/v1`.

| Milestone | Endpoints |
| --- | --- |
| M1 | `POST /auth/sign-up`, `/auth/sign-in`, `/auth/sign-out`; `GET, PATCH /me`; `POST /me/password` |
| M1 | `GET, POST /workspaces` (no prefix); `GET, PATCH` on the workspace; `/members`, `/invitations`; `POST /invitations/accept` (no prefix) |
| M1 | `/teams`, `/teams/{id}/members`, `/projects`, `/milestones`, `/tasks`, `/tasks/{id}/move`, `/tasks/{id}/comments` |
| M1 | `/sprints`, `/sprints/{id}/start`, `/sprints/{id}/complete` |
| M1 | `GET /activity`, `/search?q=`, `/overview`; `GET /health/live`, `/health/ready` (outside `/api/v1`) |
| M2 | `GET /notifications`, `POST /notifications/read`, `GET, PATCH /notification-settings`; `GET, POST /reports`, `GET /reports/{id}`, `/reports/{id}/csv`; `GET /openapi.json`, `/docs` (outside `/api/v1`) |
| M3 | `/environments`, `/deployments`, `/deployments/running`, `/deployments/{id}/failure`, `/deployments/{id}/recovery`, `/deployment-metrics`, `/ingestion-tokens`; `POST /api/v1/ingest/deployments`; `GET /system/status`; `/metrics` on an internal port |
| M4 | `GET /tasks/{id}/history`, `/sprints/{id}/flow`, `/sprints/{id}/burndown`, `/insights/cycle-time`, `/insights/waiting`, `/insights/work-distribution`; filters `actorId`, `type`, `from` and `to` on `/activity` |
| M5 | `GET /analytics/throughput`, `/analytics/flow`, `/analytics/delivery`, `/analytics/freshness`; filters `projectId`, `teamId`, `from`, `to`. They answer 503 `analytics_unavailable` when there is no analytics database |
| M6 | `POST /assistant/messages`, `POST /assistant/summaries` (both streamed); `GET /assistant/conversations`, `GET, DELETE /assistant/conversations/{id}`; `GET, PATCH /assistant/settings` |

### Streamed answers

The two `POST` endpoints of the assistant answer with `text/event-stream`. Each event is one JSON object, described by `AssistantEvent` in `packages/shared/src/assistant.ts`:

| `type` | Meaning |
| --- | --- |
| `progress` | What the assistant is doing, for people |
| `statement` | One checked statement, with the sources that were not sent before |
| `done` | The saved message and its conversation. Always the last event of a complete answer |
| `error` | The answer failed after it had begun. Nothing was saved |

A problem before the first event is a normal problem document: 429 `assistant_limit_reached` or `rate_limited`, 404 for a conversation of somebody else. Closing the connection stops the work.
