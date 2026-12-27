# Milestone 2: work that happens after the answer

## What was built

A second process, the worker, reacts to what people do. It creates notifications, sends emails, builds project status reports, reminds people of due dates and keeps the Overview cache honest. The API also gained shared rate limits and a generated API document.

## Why it is built this way

**The outbox.** Saving a change and publishing a message are two systems, so one can succeed while the other fails. Instead, the transaction that saves the change also saves a row that says "publish this". The relay (`activity/relay.ts`) reads those rows and marks them only after RabbitMQ has confirmed. With RabbitMQ stopped, rows wait.

**At least once, so everything must be repeatable.** The relay can stop between publishing and marking, and then a message goes out twice. Exactly-once delivery does not exist here. What exists is a consumer that does not mind: a notification has a unique key, and a job has an ID made of the work it does.

**Order matters inside a consumer.** `notifications/service.ts` saves the notification, then adds the email job, then acknowledges the message. A crash at any point leads to a repeat, and the repeat fills in only what is missing. Acknowledging first would lose emails.

**Facts and instructions.** "A report was requested" is a fact, sent through RabbitMQ to whoever listens. "Build report 42" is an instruction for one handler, a BullMQ job with retries and a stored failure.

## Concepts demonstrated

| Concept | Where to see it |
| --- | --- |
| Transactional outbox, single publisher by advisory lock | `activity/relay.ts` |
| Topic exchange, one queue per consumer, dead letters | `platform/broker.ts` |
| Repeatable handling | `test/messaging.test.ts`, "the same message twice" |
| Asynchronous API: 202 and a status address | `reports/routes.ts` |
| Read-your-own-writes with a shared cache | `overview/service.ts` |
| Working without a dependency | `platform/redis.ts`: commands fail at once, and the request goes on |
| Schedules by local date | `notifications/service.ts`, `remind` |
| Secrets kept out of messages | `workspaces/service.ts`, `invitationMail`: the job makes the token, so no queue ever holds one |

**Exercise.** Run `docker compose stop rabbitmq`, assign a task, and look at `outbox_messages`. Start RabbitMQ again and watch the worker's log. Then do the same with `redis`: what still works, and what waits?

## How the parts communicate

A change is saved with its event and outbox row. The relay publishes to the exchange `devtrack.events`. Each consumer has its own queue. Consumers and schedules add jobs to Redis, and the worker runs them. One request ID appears in the log line of each step.

## How to run and check it

`npm run dev` starts the API, the worker and the web application. Emails appear at http://localhost:8025, queues at http://localhost:15672 (`devtrack` / `devtrack_dev`), and the API document at http://localhost:4000/docs.

The tests in `test/messaging.test.ts` use the real servers behind small proxies, so a test can take RabbitMQ, Redis or the mail server away and give it back.

Work that failed for good is kept. After fixing the cause:

```powershell
npm run ops -- retry-dead notifications
npm run ops -- retry-jobs email
```

## Measured

Overview with 10,000 tasks: median 26 ms from the database, 1 ms from the cache (`apps/api/scripts/measure.ts`). From an assignment to its email in the local inbox: about 300 ms.

## What went wrong, and what it taught

- **The first cache measurement compared the cache with itself.** The Redis client had connected on its own, so the "without cache" line was cached too. A result that looks too good is a reason to check the measurement.
- **A test waited for an invitation email that never came.** The person had already accepted, so the job rightly sent nothing. Background work must check whether its reason still exists.
- **The plan had a table of handled events.** Writing the consumers showed that each one was already safe to repeat, so the table was left out and the decision record updated.

## What remains limited

- Emails are at least once: a crash directly after sending can repeat one.
- Only Mailpit has been used. A real mail provider needs an account and its own limits.
- The bell asks every 30 seconds instead of being told.
