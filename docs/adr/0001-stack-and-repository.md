# ADR 0001: Stack, version pins and one repository

- Status: accepted, 2026-12-27
- Decision owner: project owner
- Revisit: when `typescript-eslint` accepts TypeScript 7, when Prisma 8 publishes a matching client and migration guide, or before M5

## Context and problem

The brief fixes most of the stack: React, TypeScript, Tailwind CSS, Express, PostgreSQL, Prisma. It asks for compatible versions. On 2026-12-27 the newest versions do not all work together, and the web application, API and shared types need a home.

Verified on that date:

- `typescript` is at 7.1.2, but `typescript-eslint` 8.77.0 declares support for `>=4.8.4 <6.1.0`.
- `prisma` is at 8.0.1, while `@prisma/client` and `@prisma/adapter-pg` are at 7.10.1. Installing each package's `latest` mixes two major versions.
- Airflow 3.4.1 lists PostgreSQL 14 to 18 as supported. PostgreSQL 19 is not listed.
- Node.js 24, npm 11 and pnpm 12 are installed.

## Alternatives

| Question | Chosen | Rejected |
| --- | --- | --- |
| Repository | One repository with npm workspaces | Separate repositories: every contract change needs two coordinated releases. pnpm or Turborepo: useful for many packages; there are three, and neighbouring projects use npm |
| Frontend | Vite single-page application | Next.js: brings a second server and overlaps with the Express API that the brief asks for |
| TypeScript | 6.0.3 | 7.1.2: linting is outside its supported range |
| Prisma | 7.10.1 everywhere | 8.0.1: new package structure, no client of the same version. Drizzle or Kysely: not in the brief |
| PostgreSQL | 18, Debian `trixie` image | 19: not supported by Airflow yet. Alpine image: different text sorting from the Debian-based pgvector image needed in M6, which could corrupt text indexes on switching |

## Decision

Use one npm workspaces repository with `apps/web`, `apps/api` and `packages/shared`. Pin exact versions in the lock file, and always move `prisma`, `@prisma/client` and `@prisma/adapter-pg` together.

## Consequences

- **Good:** one install, one lock file, one pull request per feature. The PostgreSQL image can be replaced by pgvector in M6 without moving data.
- **Bad:** TypeScript and Prisma will need an upgrade later.
- **Security:** a neighbouring project recorded four high `npm audit` findings in the Prisma 7 command-line tool on 2026-12-24. That tool runs only for setup and migrations. Check again at the start of M1.
- **Operations and cost:** nothing beyond PostgreSQL to run, and no licences.
- **Verification:** a clean install, type check and lint in step 1.1.
