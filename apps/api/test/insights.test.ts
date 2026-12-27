import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, test } from 'vitest';
import type { ActivityPage, CycleTime, SprintDetail, SprintFlow, TaskHistory, TaskPage, TaskStatus, WorkDistribution } from '@devtrack/shared';
import type { Ctx } from '../src/platform/context.ts';
import { db, transaction } from '../src/platform/db.ts';
import * as insights from '../src/modules/insights/service.ts';
import { rebuildSpans } from '../src/modules/insights/repository.ts';
import * as sprints from '../src/modules/sprints/service.ts';
import * as tasks from '../src/modules/tasks/service.ts';
import { Client, join, makeProject, makeTask, owner } from './helpers.ts';

let boss: Client;
const at = (c: Client, when: string): Ctx => ({ requestId: randomUUID(), now: new Date(when), actor: { type: 'USER', id: c.me.id }, workspace: { id: c.ws, slug: '', timeZone: 'UTC', role: 'OWNER' }, quiet: true });
const blank = { description: '', type: 'FEATURE' as const, priority: 'MEDIUM' as const, status: 'BACKLOG' as const, estimate: null, assigneeId: null, milestoneId: null, sprintId: null, dueDate: null };

/** A task that enters each status at a given time. The first pair is its creation. */
async function walk(c: Client, projectId: string, steps: [TaskStatus, string][], extra: object = {}) {
  let task = await tasks.create(at(c, steps[0]![1]), { ...blank, projectId, title: 'Walk', status: steps[0]![0], ...extra });
  for (const [status, when] of steps.slice(1)) task = await tasks.update(at(c, when), task.id, { status, version: task.version });
  await transaction((tx) => rebuildSpans(tx, task.id));
  return task;
}
const spans = (taskId: string) => db.taskStatusSpan.findMany({ where: { taskId }, orderBy: { position: 'asc' } });

beforeAll(async () => { boss = await owner(); });

describe('status spans', () => {
  test('match hours worked out by hand, also for a reopened task', async () => {
    const project = await makeProject(boss);
    const task = await walk(boss, project.id, [
      ['BACKLOG', '2026-11-02T08:00:00Z'], ['IN_PROGRESS', '2026-11-02T10:00:00Z'], ['IN_REVIEW', '2026-11-02T15:00:00Z'], ['DONE', '2026-11-02T16:00:00Z'],
      ['IN_PROGRESS', '2026-11-03T16:00:00Z'], ['DONE', '2026-11-03T19:00:00Z'],
    ]);
    const { timeInStatus } = await insights.taskHistory(at(boss, '2026-11-03T20:00:00Z'), task.id);
    // In progress 5 h and 3 h. Done 24 h before it was reopened, and 1 h until now.
    expect(timeInStatus.map((t) => [t.status, t.seconds / 3600])).toEqual([['BACKLOG', 2], ['IN_PROGRESS', 8], ['IN_REVIEW', 1], ['DONE', 25]]);
  });

  test('come out the same after deleting, repeating and shuffling', async () => {
    const project = await makeProject(boss);
    const list = await Promise.all([1, 2, 3].map((n) => walk(boss, project.id, [['TODO', `2026-11-0${n}T08:00:00Z`], ['IN_PROGRESS', `2026-11-0${n}T09:00:00Z`], ['DONE', `2026-11-0${n}T12:00:00Z`]])));
    const all = async () => (await Promise.all(list.map((t) => spans(t.id)))).flat();
    const before = await all();
    expect(before).toHaveLength(9);
    await db.taskStatusSpan.deleteMany({ where: { taskId: { in: list.map((t) => t.id) } } });
    const messages = (await db.activityEvent.findMany({ where: { entityId: { in: list.map((t) => t.id) }, type: { in: ['task.created', 'task.status_changed'] } } })).flatMap((e) => [e, e]).sort(() => Math.random() - 0.5);
    await Promise.all(messages.map((e) => insights.consumer.handle({ entity: { id: e.entityId } } as never)));
    expect(await all()).toEqual(before);
    await insights.rebuildAll();
    expect(await all()).toEqual(before);
  });

  test('survive two events that were saved in the other order than they happened', async () => {
    const project = await makeProject(boss);
    const task = await walk(boss, project.id, [['TODO', '2026-11-02T08:00:00Z'], ['IN_PROGRESS', '2026-11-02T10:00:00Z'], ['IN_REVIEW', '2026-11-02T09:59:59Z']]);
    expect((await spans(task.id)).map((s) => [s.status, s.enteredAt.toISOString(), s.exitedAt?.toISOString() ?? null])).toEqual([
      ['TODO', '2026-11-02T08:00:00.000Z', '2026-11-02T10:00:00.000Z'], ['IN_PROGRESS', '2026-11-02T10:00:00.000Z', '2026-11-02T10:00:00.000Z'], ['IN_REVIEW', '2026-11-02T10:00:00.000Z', null],
    ]);
  });
});

test('cycle time and time in status match values worked out by hand', async () => {
  const c = await owner();
  const p = await makeProject(c);
  const day = '2026-11-0';
  // Cycle times: 10 h, 20 h, and 33 h for the reopened one (first start to last finish).
  await walk(c, p.id, [['TODO', `${day}2T00:00:00Z`], ['IN_PROGRESS', `${day}2T04:00:00Z`], ['DONE', `${day}2T14:00:00Z`]]);
  await walk(c, p.id, [['TODO', `${day}3T00:00:00Z`], ['IN_PROGRESS', `${day}3T02:00:00Z`], ['IN_REVIEW', `${day}3T12:00:00Z`], ['DONE', `${day}3T22:00:00Z`]]);
  await walk(c, p.id, [['IN_PROGRESS', `${day}9T08:00:00Z`], ['DONE', `${day}9T16:00:00Z`], ['IN_PROGRESS', '2026-11-10T10:00:00Z'], ['DONE', '2026-11-10T17:00:00Z']]);
  // Never started, finished outside the period, and still open: none of them has a cycle time here.
  await walk(c, p.id, [['BACKLOG', `${day}4T00:00:00Z`], ['DONE', `${day}4T06:00:00Z`]]);
  await walk(c, p.id, [['IN_PROGRESS', `${day}1T00:00:00Z`], ['DONE', '2026-11-20T00:00:00Z']]);
  await walk(c, p.id, [['IN_PROGRESS', `${day}1T00:00:00Z`]]);
  const r = await c.ok<CycleTime>('GET', `/insights/cycle-time?projectId=${p.id}&from=2026-11-02&to=2026-11-15`);
  expect(r).toMatchObject({ finished: 4, measured: 3, medianHours: 20 });
  // Between 20 and 33, seven tenths of the way: 29.1.
  expect(r.p85Hours).toBeCloseTo(29.1, 6);
  expect(r.weekly).toEqual([{ weekStart: '2026-11-02', medianHours: 15, finished: 3 }, { weekStart: '2026-11-09', medianHours: 33, finished: 1 }]);
  // Hours of all four, divided by four: backlog 6; to do 4 + 2; in progress 10 + 10 + 8 + 7; in review 10; done, before the reopening, 18.
  expect(r.timeInStatus).toEqual([{ status: 'BACKLOG', averageHours: 1.5 }, { status: 'TODO', averageHours: 1.5 }, { status: 'IN_PROGRESS', averageHours: 8.75 }, { status: 'IN_REVIEW', averageHours: 2.5 }, { status: 'DONE', averageHours: 4.5 }]);
  expect(r.slowest[0]!.hours).toBe(33);
  const none = await c.ok<CycleTime>('GET', '/insights/cycle-time?from=2025-01-01&to=2025-01-07');
  expect([none.finished, none.medianHours, none.timeInStatus]).toEqual([0, null, []]);
});

test('sprint flow adds up, and the burndown follows the history', async () => {
  const c = await owner();
  const p = await makeProject(c);
  const sprint = await sprints.create(at(c, '2026-11-01T08:00:00Z'), { projectId: p.id, name: 'S', goal: '', startsOn: '2026-11-02', endsOn: '2026-11-04' });
  const add = (estimate: number, title: string) => tasks.create(at(c, '2026-11-01T09:00:00Z'), { ...blank, projectId: p.id, title, status: 'TODO', estimate, sprintId: sprint.id });
  const [a, b, left] = [await add(3, 'a'), await add(5, 'b'), await add(8, 'left before the start')];
  await tasks.update(at(c, '2026-11-01T10:00:00Z'), left.id, { sprintId: null, version: left.version });
  await sprints.start(at(c, '2026-11-02T09:00:00Z'), sprint.id, sprint.version);
  const move = async (id: string, when: string, change: object) => tasks.update(at(c, when), id, { ...change, version: (await tasks.get(at(c, when), id)).version });
  await move(a.id, '2026-11-02T15:00:00Z', { status: 'DONE' });
  const late = await tasks.create(at(c, '2026-11-03T09:00:00Z'), { ...blank, projectId: p.id, title: 'late', status: 'TODO', estimate: 2, sprintId: sprint.id });
  await move(b.id, '2026-11-04T10:00:00Z', { sprintId: null });
  await insights.rebuildAll();

  const open = await insights.sprintFlow(at(c, '2026-11-04T11:00:00Z'), sprint.id);
  expect(open.links).toEqual([{ origin: 'PLANNED', end: 'COMPLETED', count: 1 }, { origin: 'PLANNED', end: 'DROPPED', count: 1 }, { origin: 'ADDED_LATER', end: 'OPEN', count: 1 }]);
  await sprints.complete(at(c, '2026-11-04T17:00:00Z'), sprint.id, { moveOpenTasksTo: null, version: (await c.ok<SprintDetail>('GET', `/sprints/${sprint.id}`)).version });
  const flow = await c.ok<SprintFlow>('GET', `/sprints/${sprint.id}/flow`);
  expect(flow.items.map((i) => [i.task.title, i.origin, i.end])).toEqual([['a', 'PLANNED', 'COMPLETED'], ['b', 'PLANNED', 'DROPPED'], ['late', 'ADDED_LATER', 'SPILLED']]);
  expect(flow.links.reduce((sum, l) => sum + l.count, 0)).toBe(flow.items.length);

  const { days } = await insights.burndown(at(c, '2026-12-01T00:00:00Z'), sprint.id);
  // Start: a and b, 8 points. First day: a finished, 5 left. Second day: late joins, 7 left. Third day: b left the sprint, 2 left.
  expect(days.map((d) => [d.date, d.remaining?.points, d.remaining?.tasks, d.scope?.points])).toEqual([['2026-11-01', 8, 2, 8], ['2026-11-02', 5, 1, 8], ['2026-11-03', 7, 2, 10], ['2026-11-04', 2, 1, 5]]);
  expect(days.map((d) => Math.round(d.ideal.points * 100) / 100)).toEqual([8, 5.33, 2.67, 0]);
  expect(late.key).toBeTruthy();
});

test('work distribution equals the task lists it opens', async () => {
  const c = await owner();
  const p = await makeProject(c);
  const other = await join(c, 'MEMBER');
  for (const [type, assigneeId, status] of [['BUG', other.me.id, 'DONE'], ['BUG', null, 'TODO'], ['CHORE', other.me.id, 'TODO'], ['CHORE', other.me.id, 'IN_PROGRESS'], ['FEATURE', c.me.id, 'DONE'], ['BUG', null, 'DONE']] as const) await makeTask(c, p.id, { type, assigneeId, status });
  const today = new Date().toISOString().slice(0, 10);
  const r = await c.ok<WorkDistribution>('GET', `/insights/work-distribution?from=${today}&to=${today}`);
  expect(r.finishedByType).toEqual([{ type: 'BUG', count: 2 }, { type: 'FEATURE', count: 1 }]);
  expect(r.openByAssignee.map((o) => [o.assignee?.id ?? 'none', o.count]).sort()).toEqual([[other.me.id, 2], ['none', 1]].sort());
  for (const { type, count } of r.finishedByType) expect((await c.ok<TaskPage>('GET', `/tasks?type=${type}&completedFrom=${today}&completedTo=${today}`)).total).toBe(count);
  for (const { assignee, count } of r.openByAssignee) expect((await c.ok<TaskPage>('GET', `/tasks?assigneeId=${assignee?.id ?? 'none'}&status=BACKLOG,TODO,IN_PROGRESS,IN_REVIEW`)).total).toBe(count);
});

test('a task shows its whole history in order, with its deployment', async () => {
  const c = await owner();
  const p = await makeProject(c);
  const task = await makeTask(c, p.id);
  await c.ok('PATCH', `/tasks/${task.id}`, { status: 'IN_PROGRESS', assigneeId: c.me.id, version: task.version });
  await c.ok('POST', `/tasks/${task.id}/comments`, { body: 'Looks good' });
  await c.ok('POST', '/environments', { projectId: p.id, name: 'production', isProduction: true });
  const { token } = await c.ok<{ token: string }>('POST', '/ingestion-tokens', { projectId: p.id, name: 'CI' });
  const now = new Date();
  await new Client().send('POST', '/ingest/deployments', {
    environment: 'production', source: 'test', externalId: randomUUID(), commitSha: 'abcdef0', workflowName: 'Deploy', status: 'SUCCEEDED', startedAt: now.toISOString(), finishedAt: new Date(now.getTime() + 60_000).toISOString(),
    commits: [{ sha: 'abcdef0', committedAt: now.toISOString(), subject: `${task.key} Fix` }],
  }, { Authorization: `Bearer ${token}` });
  const { items } = await c.ok<TaskHistory>('GET', `/tasks/${task.id}/history`);
  expect(items.map((i) => (i.kind === 'event' ? i.event.type : i.deployment.environment))).toEqual(['task.created', 'task.status_changed', 'task.assignee_changed', 'comment.added', 'production']);
  expect(items.map((i) => Date.parse(i.at))).toEqual(items.map((i) => Date.parse(i.at)).sort((a, b) => a - b));
});

test('activity can be narrowed by project, person, type and day', async () => {
  const c = await owner();
  const [p, q] = [await makeProject(c), await makeProject(c)];
  const other = await join(c, 'MEMBER');
  await makeTask(c, p.id);
  const task = await makeTask(other, q.id);
  await other.ok('POST', `/tasks/${task.id}/comments`, { body: 'Hello' });
  const today = new Date().toISOString().slice(0, 10);
  const types = async (query: string) => (await c.ok<ActivityPage>('GET', `/activity?${query}`)).items.map((e) => e.type);
  expect(await types(`projectId=${q.id}&type=task.created,comment.added`)).toEqual(['comment.added', 'task.created']);
  expect(await types(`actorId=${other.me.id}&type=task.created`)).toEqual(['task.created']);
  expect(await types(`projectId=${p.id}&type=comment.added`)).toEqual([]);
  expect((await types(`from=${today}&to=${today}&projectId=${q.id}`)).length).toBeGreaterThan(2);
  expect(await types('to=2020-01-01')).toEqual([]);
  expect((await c.fail('GET', '/activity?type=nonsense')).status).toBe(400);
});
