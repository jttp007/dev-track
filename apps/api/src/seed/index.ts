import { randomUUID } from 'node:crypto';
import { addDays, dateIn, weekStart, type Role } from '@devtrack/shared';
import type { Ctx } from '../platform/context.ts';
import type { Message } from '../platform/broker.ts';
import { db } from '../platform/db.ts';
import { hashPassword } from '../modules/auth/service.ts';
import * as deployments from '../modules/deployments/service.ts';
import { reindexAll } from '../modules/assistant/indexer.ts';
import { rebuildAll } from '../modules/insights/service.ts';
import * as notifications from '../modules/notifications/service.ts';
import * as projects from '../modules/projects/service.ts';
import * as reports from '../modules/reports/service.ts';
import * as sprints from '../modules/sprints/service.ts';
import * as comments from '../modules/tasks/comments.ts';
import * as tasks from '../modules/tasks/service.ts';
import * as teams from '../modules/teams/service.ts';
import * as workspaces from '../modules/workspaces/service.ts';
import { redis } from '../platform/redis.ts';
import { billing, mobile, people, platform, portal, remarks, type Item } from './content.ts';

/**
 * Demonstration data: 14 weeks of invented work, ending now. It goes through the same services as real use, in time order
 * and with a fixed random sequence, so the history, numbers and rules are consistent and the same shape every time.
 */
const DEMO_PASSWORD = 'devtrack-demo';
const WEEKS = 14;
if (process.env.NODE_ENV === 'production') throw new Error('Demonstration data must not be created in production');

let state = 20_261;
const random = () => {
  // mulberry32
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
};
const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;

const now = new Date();
const today = dateIn(now, 'UTC');
// The nearest Monday, so that the active sprint is always between three days and ten days old.
const monday = weekStart(addDays(today, 4));
/** A moment during working hours, `day` days from that Monday. */
const at = (day: number, hour: number) => new Date(Date.parse(`${addDays(monday, day)}T00:00:00Z`) + Math.round((hour + random() * 0.9) * 3_600_000));
const START = -7 * WEEKS;
/** The last day that is in the past whatever the weekday. */
const RECENT = -5;
/** For steps that must follow each other: seven minutes later each time. */
let clock = at(START - 6, 8).getTime();
const next = () => new Date((clock += 7 * 60_000));

async function seed() {
  if (await db.workspace.findFirst({ where: { isDemo: true } })) return console.log('The demonstration workspace already exists. Use npm run db:reset to start again.');

  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const users = await Promise.all(people.map((p) => db.user.create({ data: { name: p.name, email: p.email, passwordHash, createdAt: next() } })));
  const workspace = await workspaces.create(users[0]!.id, { name: 'Northwind Demo', timeZone: 'UTC' }, randomUUID(), next(), true);
  const as = (who: number, when: Date): Ctx => ({ requestId: randomUUID(), now: when, actor: { type: 'USER', id: users[who]!.id }, workspace: { id: workspace.id, slug: workspace.slug, timeZone: 'UTC', role: people[who]!.role as Role }, quiet: true });
  for (const [i, person] of people.entries()) {
    if (i === 0) continue;
    const { link } = await workspaces.invite(as(0, next()), { email: person.email, role: person.role });
    await workspaces.acceptInvitation({ id: randomUUID(), user: users[i]! }, link.split('#')[1]!, randomUUID(), next());
  }

  const team = async (name: string, description: string, members: number[]) => {
    const created = await teams.create(as(1, next()), { name, description });
    for (const m of members) await teams.addMember(as(1, next()), created.id, users[m]!.id);
    return created;
  };
  const product = await team('Product', 'The customer portal, from sign-in to returns.', [1, 2, 3]);
  const core = await team('Platform', 'Billing, infrastructure and everything that must never stop.', [1, 4, 5]);

  // Actions are collected first and run in time order, so event numbers follow the clock.
  const plan: { when: Date; run: (when: Date) => Promise<void> }[] = [];
  let running = false;
  const later = (when: Date, run: (when: Date) => Promise<void>) => {
    if (when >= now) return;
    // An action may plan a consequence while the plan runs; it takes its place in time.
    const place = running ? plan.findIndex((p) => p.when > when) : -1;
    if (place < 0) plan.push({ when, run }); else plan.splice(place, 0, { when, run });
  };

  interface Track { id: string; members: number[]; milestones: string[]; made: Map<number, string> }
  const project = async (key: string, name: string, description: string, teamId: string, members: number[], milestoneList: [string, number, string][], targetDay: number, status: 'ACTIVE' | 'PLANNED' = 'ACTIVE'): Promise<Track> => {
    const created = await projects.create(as(1, next()), { key, name, description, status, teamId, startDate: addDays(monday, START), targetDate: addDays(monday, targetDay) });
    const milestones = [];
    for (const [title, day, about] of milestoneList) milestones.push((await projects.createMilestone(as(1, next()), { projectId: created.id, name: title, description: about, dueDate: addDays(monday, day) })).id);
    return { id: created.id, members, milestones, made: new Map() };
  };

  const create = (track: Track, index: number, item: Item, when: Date, extra: { due?: string; milestone?: number; status?: 'BACKLOG' | 'TODO' } = {}) => {
    const [title, type, priority, estimate, description = ''] = item;
    const author = pick(track.members);
    later(when, async (w) => {
      track.made.set(index, (await tasks.create(as(author, w), {
        projectId: track.id, title, description, type, priority, estimate, status: extra.status ?? 'BACKLOG', assigneeId: null, sprintId: null,
        milestoneId: extra.milestone === undefined ? null : track.milestones[extra.milestone]!, dueDate: extra.due ?? null,
      })).id);
    });
  };
  const change = (track: Track, index: number, who: number, when: Date, input: Omit<Parameters<typeof tasks.update>[2], 'version'>) =>
    later(when, async (w) => {
      const id = track.made.get(index);
      if (id) await tasks.update(as(who, w), id, { ...input, version: (await tasks.get(as(who, w), id)).version });
    });
  const say = (track: Track, index: number, who: number, when: Date, text: string) =>
    later(when, async (w) => { const id = track.made.get(index); if (id) await comments.add(as(who, w), id, text); });
  /** To do, in progress, in review and done, over some working days. `until` stops the work earlier. */
  const work = (track: Track, index: number, who: number, day: number, days: number, until: 'DONE' | 'IN_REVIEW' | 'IN_PROGRESS' = 'DONE') => {
    const start = 9 + random() * 3;
    change(track, index, who, at(day, start), { status: 'IN_PROGRESS', assigneeId: users[who]!.id });
    if (random() < 0.45) say(track, index, who, at(day, start + 3), pick(remarks));
    if (until === 'IN_PROGRESS') return;
    const reviewer = pick(track.members.filter((m) => m !== who));
    const review = day + Math.max(0, days - 1);
    change(track, index, who, at(review, 14), { status: 'IN_REVIEW' });
    if (random() < 0.4) say(track, index, reviewer, at(review, 15.5), `@[${users[who]!.name}](${users[who]!.id}) ${pick(remarks)}`);
    if (until === 'IN_REVIEW') return;
    if (random() < 0.12) {
      change(track, index, reviewer, at(review, 16.5), { status: 'IN_PROGRESS' });
      change(track, index, who, at(day + days, 10), { status: 'IN_REVIEW' });
    }
    change(track, index, reviewer, at(day + days, 15), { status: 'DONE' });
  };

  const web = await project('WEB', 'Customer portal', 'Where customers follow orders, return items and manage a business account.', product.id, [1, 2, 3], [
    ['Orders and returns', START + 41, 'Customers can see, track and return orders without calling us.'], ['Business accounts', START + 83, 'Colleagues, approvals and limits.'], ['Contracts and quotes', 10, 'Prices per customer, quotes and documents.'],
  ], 45);
  const bill = await project('BILL', 'Billing API', 'Charges, invoices and the ledger behind every product.', core.id, [4, 5, 1], [
    ['Ledger split', START + 38, 'Invoices no longer hold balances.'], ['Annual plans live', 4, 'Yearly prices, proration and credit notes.'],
  ], 30);
  const ops = await project('OPS', 'Infrastructure renewal', 'Safer releases, tested backups and fewer night calls. No sprints: work flows as it comes.', core.id, [4, 5], [['Old servers switched off', 12, 'Nothing depends on the previous data center.']], 20);
  const app = await project('APP', 'Mobile companion', 'An early look at what a mobile app should do first.', product.id, [2, 3], [], 90, 'PLANNED');

  /** Six completed sprints, one active and one being planned. */
  const runSprints = (track: Track, items: Item[], perSprint: number) => {
    const sprintIds: string[] = [];
    let index = 0;
    for (let n = 0; n < 8; n++) {
      const first = START + n * 14 + 7 * (WEEKS - 13);
      const lead = track.members[2]! === 1 ? 1 : track.members[0]!;
      later(at(Math.min(first - 4, RECENT), 8), async (w) => {
        const goal = ['A smooth start', 'Fewer support calls', 'Returns without email', 'Trust in every number', 'Ready for larger customers', 'Faster for everyone', 'Finish what is open', 'Next steps'][n]!;
        sprintIds[n] = (await sprints.create(as(lead, w), { projectId: track.id, name: `Sprint ${n + 1}`, goal, startsOn: addDays(monday, first), endsOn: addDays(monday, first + 11) })).id;
      });
      const count = n === 7 ? 3 : perSprint;
      for (let k = 0; k < count && index < items.length; k++, index++) {
        const task = index;
        const who = track.members[k % track.members.length]!;
        const due = n !== 6 ? undefined : k === 3 ? addDays(today, -2) : k === 4 ? addDays(today, 2) : addDays(monday, first + 11);
        create(track, task, items[task]!, at(Math.min(first - 10 + (k % 5), RECENT - 1), 10 + k * 0.7), { due, milestone: n < 3 ? 0 : n < 6 ? Math.min(1, track.milestones.length - 1) : track.milestones.length - 1 });
        const addedLater = k === count - 1 && n % 2 === 1;
        later(at(Math.min(addedLater ? first + 3 : first - 3, RECENT), 11 + k * 0.2), async (w) => {
          const id = track.made.get(task)!;
          await tasks.update(as(lead, w), id, { sprintId: sprintIds[n]!, status: 'TODO', assigneeId: users[who]!.id, version: (await tasks.get(as(lead, w), id)).version });
        });
        if (n === 7) continue;
        const spills = n < 6 && (k + n) % 6 === 4;
        const start = first + (addedLater ? 4 : [0, 0, 1, 2, 3, 4, 7][k % 7]!);
        if (n === 6) work(track, task, who, start, 2 + (k % 3), k % 4 === 3 ? 'IN_REVIEW' : 'DONE');
        else if (spills) { change(track, task, who, at(first + 8, 10), { status: 'IN_PROGRESS' }); work(track, task, who, first + 15, 2); }
        else work(track, task, who, start, 1 + Math.floor(random() * 4));
      }
      if (n < 7) {
        later(at(first, 9), async (w) => { await sprints.start(as(lead, w), sprintIds[n]!, 1); });
        if (n < 6) {
          later(at(first + 11, 16.5), async (w) => {
            const sprint = await sprints.get(as(lead, w), sprintIds[n]!);
            await sprints.complete(as(lead, w), sprint.id, { moveOpenTasksTo: sprintIds[n + 1] ?? null, version: sprint.version });
          });
        }
      }
    }
    // The rest waits in the backlog.
    for (; index < items.length; index++) create(track, index, items[index]!, at(-30 + (index % 28), 13), index % 5 === 0 ? { due: addDays(today, 20 + index) } : {});
  };
  runSprints(web, portal, 5);
  runSprints(bill, billing, 4);
  // Something for the owner's own list and notifications.
  change(web, 38, 1, at(RECENT, 12), { assigneeId: users[0]!.id, dueDate: addDays(today, 1), status: 'TODO' });
  say(web, 38, 1, at(RECENT, 12.5), `@[${users[0]!.name}](${users[0]!.id}) could you decide this before the sprint review?`);

  // Infrastructure work has no sprints. Some of it is late, and one task was given up.
  platform.forEach((item, i) => {
    const day = START + 4 + i * 6;
    const who = ops.members[i % 2]!;
    create(ops, i, item, at(Math.min(day - 3, RECENT - 1 - (i % 4)), 9 + (i % 6)), { due: i >= 14 ? addDays(today, [-3, 2, 5, 12][i - 14]!) : undefined, status: 'TODO', milestone: i < 6 || i === 17 ? 0 : undefined });
    if (i === 13) change(ops, i, 1, at(day, 11), { status: 'CANCELED' });
    else if (i < 13) work(ops, i, who, day, 1 + Math.floor(random() * 5));
    else if (i < 16) work(ops, i, who, RECENT - 1, 2, i === 15 ? 'IN_REVIEW' : 'IN_PROGRESS');
  });
  // Releases twice a week. Each one ships what was finished since the last one, so commits, tasks and dates agree.
  const release = async (key: string, track: Track, days: number[]) => {
    for (const [name, isProduction] of [['production', true], ['staging', false]] as const) await deployments.createEnvironment(as(1, next()), { projectId: track.id, name, isProduction });
    const token = await deployments.createToken(as(1, next()), { projectId: track.id, name: 'Release pipeline' });
    let shippedUntil = at(START, 8);
    let run = 100;
    const sha = () => Array.from({ length: 40 }, () => Math.floor(random() * 16).toString(16)).join('');
    for (let week = 0; week <= WEEKS; week++) for (const day of days) {
      const [size, fails, breaks, hours] = [180 + random() * 240, random() < 0.1, random() < 0.14, 0.4 + random() * 5];
      later(at(START + week * 7 + day, 15), async (w) => {
        const done = await db.task.findMany({ where: { projectId: track.id, completedAt: { gt: shippedUntil, lte: w } }, orderBy: { completedAt: 'desc' } });
        if (!done.length) return;
        const commits = done.map((t) => ({ sha: sha(), committedAt: new Date(t.completedAt!.getTime() - (2 + random() * 20) * 3_600_000).toISOString(), subject: `${key}-${t.number} ${t.title}` }));
        const report = async (environment: string, start: Date, failed: boolean) => {
          const ctx: Ctx = { ...as(1, new Date(start.getTime() + size * 1000)), actor: { type: 'INTEGRATION', id: token.id } };
          const steps = ([['Lint and types', 0.12], ['Tests', 0.42], ['Build images', 0.3], ['Release', 0.16]] as const).map(([name, share], i) => ({ name, result: failed ? (['SUCCEEDED', 'FAILED', 'SKIPPED', 'SKIPPED'] as const)[i]! : 'SUCCEEDED' as const, seconds: failed && i > 1 ? null : Math.round(size * share) }));
          return deployments.ingest(ctx, { id: track.id, key }, {
            environment, source: 'demo-seed', externalId: String(run++), commitSha: commits[0]!.sha, workflowName: 'Release', runUrl: null, status: failed ? 'FAILED' : 'SUCCEEDED',
            startedAt: start.toISOString(), finishedAt: new Date(start.getTime() + size * 1000).toISOString(), steps, commits,
          });
        };
        const minutes = (n: number) => new Date(w.getTime() + n * 60_000);
        shippedUntil = w;
        await report('staging', w, false);
        if (fails) later(minutes(20), async (start) => { await report('production', start, true); });
        later(minutes(fails ? 45 : 20), async (start) => {
          const live = await report('production', start, false);
          const broke = new Date(minutes(60).getTime() + hours * 1_200_000);
          const fixed = new Date(broke.getTime() + hours * 3_600_000);
          if (!breaks || fixed >= now) return;
          later(broke, async (moment) => { await deployments.reportFailure(as(1, moment), live.id); });
          later(fixed, async (moment) => { await deployments.reportRecovery(as(1, moment), live.id); });
        });
      });
    }
  };
  await release('WEB', web, [1, 3]);
  await release('BILL', bill, [2]);
  await release('OPS', ops, [0]);
  mobile.forEach((item, i) => create(app, i, item, at(-12 + i, 11), {}));

  // Each Friday, a milestone near its date is closed when all its work is done.
  for (let week = 0; week <= WEEKS; week++) {
    for (const track of [web, bill, ops]) {
      later(at(START + week * 7 + 4, 17), async (w) => {
        for (const m of (await projects.listMilestones(as(1, w), track.id)).items) {
          if (!m.completedAt && m.taskCount && m.doneCount === m.taskCount && dateIn(w, 'UTC') >= addDays(m.dueDate!, -7)) await projects.updateMilestone(as(1, w), m.id, { completed: true, version: m.version });
        }
      });
    }
  }

  plan.sort((a, b) => a.when.getTime() - b.when.getTime());
  running = true;
  for (const { when, run } of plan) await run(when);

  await rebuildAll();
  await reindexAll();
  // The history was not announced, so the last days are turned into notifications here, without emails.
  const recent = await db.activityEvent.findMany({ where: { workspaceId: workspace.id, occurredAt: { gte: new Date(now.getTime() - 9 * 86_400_000) } }, orderBy: { seq: 'asc' } });
  for (const e of recent) {
    await notifications.handle({ ...e, type: e.type as Message['type'], seq: String(e.seq), entity: { type: e.entityType, id: e.entityId, label: e.entityLabel }, actor: { type: e.actorType, id: e.actorId }, data: e.data as Message['data'], occurredAt: e.occurredAt.toISOString() }, false);
  }
  await db.notification.updateMany({ where: { workspaceId: workspace.id, createdAt: { lt: new Date(now.getTime() - 4 * 86_400_000) } }, data: { readAt: now } });
  const report = await reports.request(as(0, now), { projectId: web.id, from: addDays(today, -27), to: today });
  await reports.build({ requestId: randomUUID(), reportId: report.id }, true);

  const [taskCount, eventCount] = await Promise.all([db.task.count({ where: { workspaceId: workspace.id } }), db.activityEvent.count({ where: { workspaceId: workspace.id } })]);
  console.log(`Demonstration workspace created: ${taskCount} tasks and ${eventCount} activity records. Sign in as ${people[0].email} with the password ${DEMO_PASSWORD}.`);
}

try {
  await seed();
} finally {
  redis.disconnect();
  await db.$disconnect();
}
