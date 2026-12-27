# ADR 0003: Sign-in, roles and workspace isolation

- Status: accepted, 2026-12-27
- Decision owner: project owner
- Revisit: before any hosting with real users' data, or when adding an identity provider

## Context and problem

The brief lists workspaces, teams and recorded actors, but no sign-in. Without knowing who acts, none of these can be real. We need proof of identity, a role model, and a way to keep workspaces apart.

## Alternatives

| Question | Chosen | Rejected |
| --- | --- | --- |
| Session | Random token in an `HttpOnly` cookie, hash stored in the database | JWT: cannot be revoked without extra storage. External provider: needs an account and hides the concepts to be learned |
| Roles | Owner, admin, member, viewer, per workspace | Per-project permissions: much more complexity, not requested |
| Isolation | `workspace_id` in every query and in composite foreign keys | PostgreSQL row-level security: a stronger safety net, but every query has to run in a transaction that sets the workspace first. One database per workspace: heavy to operate |

## Decision

- Passwords are hashed with argon2id. An unknown email takes the same path and time as a wrong password, and gives the same message.
- The session token is 32 random bytes. The database stores its SHA-256 hash. Sessions end after 30 days, or 7 days without use. Changing the password ends all other sessions.
- The cookie is `HttpOnly`, `Secure` and `SameSite=Lax`. Requests that change data also need the header `X-Requested-With: devtrack`.
- Each route declares the lowest role that may use it, and one function enforces it. Services check ownership, such as "only the author edits a comment". Repositories require a `workspaceId`. A record in another workspace answers 404.
- Invitations are single-use links that expire after 7 days. In M1 the inviter copies the link, which is shown once. In M2 the email job creates a new token when it sends, and replaces the stored hash. The token is never placed in an event or a job. Resending or retrying therefore makes an earlier link invalid, and the newest email always works.

This follows the design already used in the neighbouring `fintrack` project.

## Consequences

- **Good:** immediate sign-out everywhere. The database rejects links between workspaces even if the code has a bug.
- **Bad:** a read that forgets its workspace filter is not stopped by the database. Tests must catch it, so each endpoint has an isolation test.
- **Security, remaining risks:** no two-factor sign-in and no password reset. Sign-up reveals whether an email is registered. All three are acceptable locally and must be handled before outside users arrive.
- **Performance:** one indexed session lookup per request.
- **Verification:** a test walks every route without a session, and isolation tests cover every endpoint.
