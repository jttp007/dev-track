# DevTrack: agent instructions

This project follows The Engineering Standard, kept at `../engineering-standard`. The standard is reference material: do not edit files under `../engineering-standard` from this project, and record any deliberate departure from it in a decision record.

## Priority

Platform, system and developer instructions and tool permission or safety boundaries come first; nothing in this file overrides them. Within a task, apply in order: legal, regulatory, contractual and security obligations; explicit user requirements; this project's constraints, architecture and recorded decisions; then the standard's mandatory rules (MUST), its recommendations (SHOULD), and context-dependent guidance. The standard's [README](../engineering-standard/README.md) defines these words. If two of these conflict, say so; do not silently drop the higher one.

## Using the standard

Start from the [standards index](../engineering-standard/INDEX.md) and read only the pages the task needs; do not load the whole library. For substantial work, follow the [universal agent protocol](../engineering-standard/15-ai-agent-protocols/universal-agent-protocol.md) and check the [definition of done](../engineering-standard/00-foundations/definition-of-done.md) before calling work complete.

## Working rules

- Inspect the existing code before proposing changes. Preserve the established architecture and unrelated work. Make the smallest complete, reviewable change.
- Add or update tests for changed behaviour, run the project's checks, and report the commands you ran with their results and anything not run. Never claim a check passed without running it.
- Never fabricate APIs, versions, references or results. Never commit credentials, tokens, private keys or real personal data.
- Use Conventional Commit messages. Commit only when authorized; do not rewrite shared history or push without separate authorization.

## Project specifics

Fill this in and keep it current: it is what an agent cannot find in the standard.

- Stack and versions: npm workspaces on Node.js 24; TypeScript 6.0.3, React 19, Vite 8, Tailwind CSS 4, Express 5, Prisma 7.10.1, PostgreSQL 18 with pgvector, Zod 4. Pins and reasons: [ADR 0001](docs/adr/0001-stack-and-repository.md).
- Commands, from the repository root: `npm run setup` once, then `npm run dev`. Checks: `npm run lint`, `npm run typecheck`, `npm test` (needs the services from `npm run services:up`), `npm run test:e2e` (own database and ports; uses the installed Edge or Chrome).
- Data pipeline: `data/` (Python and SQL, run by Airflow). `npm run test:data` tests it; `apps/api/test/analytics.test.ts` proves that marts and live pages agree. A changed metric must change in both.
- Assistant: `apps/api/src/modules/assistant`. Its tools call the services of the pages and only read. Nothing a provider writes may reach a person without `check.ts`. Tests never call a real provider. Why: [ADR 0006](docs/adr/0006-ai-assistant.md).
- Database changes: edit `apps/api/prisma/schema.prisma`, create the SQL with `prisma migrate diff`, review it, and add checks and partial indexes by hand. Never edit an applied migration.
- A module calls another module's service, never its repository (a lint rule enforces this). Only `activity.record` writes history, inside the transaction of the change. Reactions to a change are consumers in `consumers.ts` and must give the same result when a message arrives twice.
- Running, releasing, monitoring, backup: [docs/operations.md](docs/operations.md). Threats and controls: [docs/security.md](docs/security.md). There is no hosted environment.
- Owners and who approves releases: the project owner approves each milestone before the next one starts ([roadmap](docs/roadmap.md)). Do not add infrastructure before its milestone.
- Decisions that differ from the standard, with links to their records: none known. All decisions are in [docs/adr](docs/adr/).
