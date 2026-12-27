# Milestone 1: the full-stack application

## What was built

Accounts, workspaces with four roles, invitations, teams, projects, milestones, tasks, comments with mentions, a Kanban board, sprints, search, an Overview and a history of every change. All of it reads and writes PostgreSQL.

## Why it is built this way

- **One declaration per endpoint.** `platform/http.ts` takes a path, the lowest role, and Zod schemas for input and output. Authentication, authorization, validation and the shape of the answer cannot be forgotten, because there is no other way to add a route. In Milestone 2 the same declarations produce the API documentation.
- **History is part of the change.** A service changes a record and calls `activity.record` in one transaction. The application's database role cannot update or delete that table.
- **The database is the last line of defence.** Composite foreign keys make a link between two workspaces impossible, and a partial unique index allows one active sprint per project even when two people start one at the same moment.
- **Shared contracts.** The web application checks a form with the same schema as the API, and gets its types from it.

## Concepts demonstrated

| Concept | Where to see it |
| --- | --- |
| Optimistic concurrency | `tasks/service.ts`: `update ... where version = ?`; the losing person keeps their text (`task-page.tsx`) |
| Ordering without renumbering | `tasks/service.ts`, `move`: a rank between two neighbours, compared byte by byte |
| Keyset pagination | `platform/cursor.ts`: signed, and bound to its filters |
| Session security | `auth/service.ts`: only a hash of the token is stored; a wrong email and a wrong password take equally long |
| Optimistic interface | `board.tsx`: the card moves at once and returns if the server refuses |
| State in the address | `task-list.tsx`: a filtered list can be shared, and each Overview number links to its own list |
| Accessible drag and drop | `board.tsx`: mouse, touch, keyboard and menu all do the same |

**Exercise.** Remove the `version` condition in `tasks/repository.ts`, run the API tests, and see which one fails. Then explain why the test needs two requests at the same time.

## How the parts communicate

The browser calls `/api` on its own origin. Vite forwards it to the API (in production nginx does). The API runs one transaction per use case and answers with the new record.

## How to run and check it

The commands are in the [README](../../README.md). `apps/api/test/access.test.ts` walks every route and fails when a new one is not covered.

## Measured

10,000 tasks in one project, 40 repetitions per read, on the development laptop (`apps/api/scripts/measure.ts`, 2026-12-27). Times are inside the API process, without network.

| Read | Median | 95th percentile |
| --- | --- | --- |
| Board, 50 cards per column | 33 ms | 41 ms |
| Task list, first page | 25 ms | 27 ms |
| Task list filtered by text | 14 ms | 16 ms |
| Overview | 42 ms | 46 ms |
| Search | 67 ms | 349 ms |

## What went wrong, and what it taught

- **All chart bars were black, and every test passed.** Tailwind removes theme colors that it cannot find in the source, and the charts build the color's name at run time. Only looking at the page showed it.
- **The API listened on the web server's port.** The tool that starts the servers sets `PORT`, and that beat the value in `.env`. The setting is now `API_PORT`. Generic names in the environment belong to everyone.
- **A test plan found a wrong sentence.** The interface said that removing a member unassigns their tasks. It does not, and the text now says so.

## What remains limited

- No email is sent until Milestone 2: an invitation is a link to copy.
- There is no password reset and no second sign-in step. Both are needed before real use.
- Others' changes appear when a page is opened or focused again, not live.
