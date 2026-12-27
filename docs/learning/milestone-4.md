# Milestone 4: from recorded events to answers

## What was built

The complete history of each task, including the releases that carried it. An activity view with filters that can be shared as a link. The time each task spent in each status, cycle time, sprint flow, burndown, and the distribution of work.

## Why it is built this way

**Events first, answers later.** Milestone 1 wrote an event for every change without knowing who would read it. This milestone needed no new writing at all: the history of three milestones was already there. Lost history cannot be recovered, so recording had to come first.

**A projection is thrown away and calculated again.** `task_status_spans` is not updated step by step. The consumer reads all events of the task, deletes its rows and writes them new. This costs a little more work and removes a whole class of errors: a message that arrives twice, late or in the wrong order cannot make the result wrong, because the message only says which task to look at.

**A membership is a fact, not a field.** `tasks.sprint_id` says where a task is. Only `sprint_memberships` knows that it was planned, left, came back and spilled over. The flow chart counts those entries, so what came in always equals what went out plus what is open.

**The median and the 85th percentile, not the average.** One task that waited for a month pulls an average far away from what usually happens. The median says what is usual. The 85th percentile says what can be promised.

**No ranking of people.** The page shows how much open work each person has, to help share it. It does not show who finished most: that number rewards small tasks and punishes the person who helps others.

## Concepts demonstrated

| Concept | Where to see it |
| --- | --- |
| Projection with full recalculation | `rebuildSpans` in `insights/repository.ts` |
| Window functions: `row_number`, `lead`, running `max` | The same query |
| Shared and exclusive advisory locks | Many single rebuilds together, one complete rebuild alone |
| `LATERAL` joins and `FILTER` | `finished` and `burndown` in the same file |
| Backfill inside a migration | `prisma/migrations/20261228090000_status_spans` |
| Filters in the address | `features/period.tsx`, `features/activity/page.tsx` |

**Exercise.** Empty the table `task_status_spans` in the development database and open Insights: the numbers are gone. Run `npm run ops -- rebuild-spans`: they are back, and identical.

## What went wrong, and what it taught

- **Time ran backwards.** Two requests that arrive in the same moment can be saved in the other order, so the second event carries the earlier time. A span would then end before it starts. A database check refuses this, and a running maximum in the query prevents it.
- **A finished task was "Still open".** In a running sprint the outcome of a task is not written yet, so the first version of the chart showed all of them as open, next to a card that said "3 of 4 finished". Two numbers on one screen must follow the same rule.
- **Axis steps of 30 hours.** The labels changed between hours and days on one axis. Each chart now chooses one unit.

## What remains limited

- The burndown uses the latest estimate of a task for all days, because old estimates are not part of a membership.
- Work is linked to a deployment only by the task key in a commit message. A commit without a key delivers nothing visible.
