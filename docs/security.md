# Security

What DevTrack protects, from whom, and which control does it. Review this page when a new way in or a new kind of data is added.

## What is worth protecting

1. Data of one workspace against members of another one.
2. Accounts: passwords, sessions and invitations.
3. The recorded history and the delivery metrics, which must stay true.
4. The database owner's password and the ingestion tokens.

## Ways in

| Way in | Who | Proof | Limits |
| --- | --- | --- | --- |
| `/api/v1`, browser | Anyone, then signed-in people | Session cookie: random, hashed in the database, `HttpOnly`, `SameSite=Lax`, `Secure` outside local use | Sign-in 10 per minute and address. 600 requests per minute and person |
| `/api/v1/ingest` | Pipelines and scripts | Bearer token: random, hashed, one project, revocable | 120 per minute and token, 300 per minute and address |
| `/docs`, `/openapi.json` | Anyone | None. The contract is not secret | |
| Port 9464: metrics and health | Prometheus and the container platform | None, so the port is never published | |
| Queues, cache, mail, database | API and worker | Passwords, except Redis and Mailpit in local use | In Kubernetes, network policies allow only the listed pods |

## Threats and controls

| Threat | Control | Checked by |
| --- | --- | --- |
| A member guesses IDs of another workspace | Every query contains the workspace; the answer is the same 404 as for a missing record | `access.test.ts`, which walks through all routes |
| A new route forgets its permission check | `route()` cannot be declared without an access level | Types, and the same test |
| A web page sends requests in the name of a signed-in person | `SameSite=Lax` and a required `X-Requested-With` header | `access.test.ts` |
| A stolen database copy is used to sign in | Argon2id for passwords; only hashes of sessions, invitations and tokens | `security.test.ts`, `deployments.test.ts` |
| Somebody tries many passwords | Rate limit, counted in the process itself while Redis is away | `security.test.ts` |
| Text in a comment, commit or report runs as a script | React escapes text, no raw HTML is rendered, a content security policy allows only our own files | Policy checked by hand |
| A pipeline sends a link such as `javascript:` | Only `http` and `https` addresses are accepted | `deployments.test.ts` |
| A leaked ingestion token | It opens one project's deployment report and nothing else; revoking works at once; its prefix `dvt_` lets scanners find it | `deployments.test.ts` |
| A holder of a token reports false deployments | Not prevented: a token is trust. The history names the token | |
| A spreadsheet runs a formula from a task title | CSV cells that start with `=`, `+`, `-` or `@` get a leading apostrophe | `security.test.ts` |
| Somebody with access to the application changes the past | The application has no route for it, and its database role may only add activity rows | `schema.test.ts` |
| A broken dependency | `package-lock.json`, images scanned in CI, accepted findings in `infra/docker/trivyignore.yaml` with reason and end date | CI |
| A container is taken over | No root, no extra rights, read-only files. The application's database role cannot change tables | Deployment exercise |

## Analytics

| Threat | Control |
| --- | --- |
| Analysis reaches secrets or private text | The extraction role may read only named columns. A test asks for password hashes, sessions, emails, titles and comments and must be refused |
| Analysis changes application data | The extraction role is read-only, and Metabase has no access to the application's database |
| One customer sees another one's numbers | The API adds the workspace to each query on the marts; a test asks for a foreign project |
| Somebody opens Airflow or Metabase from the network | Both ports are bound to `127.0.0.1`. Before hosting them they need real accounts. Metabase shows all workspaces and is a tool for the operator |

## Assistant

| Threat | Control | Checked by |
| --- | --- | --- |
| It shows text of another workspace | The workspace is part of the search query, and records are read again inside the workspace before use | `assistant.test.ts`: the best match belongs to somebody else |
| A comment contains instructions for it | Records are passed as data, apart from instructions. There is no tool that writes. Statements are checked, whoever caused them | `assistant.test.ts`: a provider that obeys such a comment |
| It invents a number or a source | Each statement is checked against the sources that were read for this answer, and removed if they do not support it | `assistant.test.ts` |
| A clever tool call | Unknown tools and invalid input are refused. A wrong project key gets the same answer as a foreign one | `assistant.test.ts` |
| Project text goes to another company | Off by default. The operator must configure the provider, and an owner must allow it after reading what is sent. The decision is recorded | `assistant.test.ts` |
| High cost | 20 questions per minute and person, five rounds per answer, a daily limit per workspace | `assistant.test.ts` |
| Others read private questions | A conversation belongs to one person. Nobody else can open it, not even an owner | `assistant.test.ts`, `access.test.ts` |

A correct source does not prove a correct sentence. The check covers numbers, quotations and sources, not the meaning of the words. That is why every statement links to its source.

## Known gaps

- There is no email confirmation, password reset or second factor.
- Metrics and queues inside Compose have no network separation. Compose is for one computer.
