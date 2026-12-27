import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { CycleTime, DeliveryMetrics, DeliveryTrend, FlowTrend, Freshness, SprintDetail, TeamDetail, Throughput } from '@devtrack/shared';
import type { Ctx } from '../src/platform/context.ts';
import { closeAnalytics } from '../src/platform/analytics.ts';
import * as sprints from '../src/modules/sprints/service.ts';
import * as tasks from '../src/modules/tasks/service.ts';
import { rebuildAll } from '../src/modules/insights/service.ts';
import { buildMarts } from '../scripts/marts.ts';
import { Client, makeProject, owner } from './helpers.ts';
import { testEnv } from '../vitest.config.ts';

// The same definitions exist twice: in TypeScript for the live pages and in SQL for the marts. This test runs both on the same records.
const zone = 'Pacific/Auckland';
const at = (c: Client, when: string): Ctx => ({ requestId: randomUUID(), now: new Date(when), actor: { type: 'USER', id: c.me.id }, workspace: { id: c.ws, slug: '', timeZone: zone, role: 'OWNER' }, quiet: true });
const blank = { description: '', type: 'FEATURE' as const, priority: 'MEDIUM' as const, estimate: 2, assigneeId: null, milestoneId: null, sprintId: null, dueDate: null };

let boss: Client;
let web: string;
let api: string;
let teamId: string;
const period = 'from=2026-10-05&to=2026-11-22';

async function walk(projectId: string, steps: [string, string][], extra: object = {}) {
  let task = await tasks.create(at(boss, steps[0]![1]), { ...blank, projectId, title: 'Task', status: steps[0]![0] as 'TODO', ...extra });
  for (const [status, when] of steps.slice(1)) task = await tasks.update(at(boss, when), task.id, { status: status as 'DONE', version: task.version });
  return task;
}

beforeAll(async () => {
  boss = await owner(zone);
  const other = await owner();
  teamId = (await boss.ok<TeamDetail>('POST', '/teams', { name: 'Core' })).id;
  web = (await makeProject(boss, { teamId, name: 'Web' })).id;
  api = (await makeProject(boss, { name: 'API' })).id;
  const gone = (await makeProject(boss, { name: 'Gone' })).id;
  await makeProject(other);

  await walk(web, [['TODO', '2026-10-05T00:00:00Z'], ['IN_PROGRESS', '2026-10-06T00:00:00Z'], ['IN_REVIEW', '2026-10-07T00:00:00Z'], ['DONE', '2026-10-08T00:00:00Z']]);
  // Finished, reopened, finished again. It counts once, in the week of the last finish.
  await walk(web, [['IN_PROGRESS', '2026-10-06T00:00:00Z'], ['DONE', '2026-10-07T00:00:00Z'], ['IN_PROGRESS', '2026-10-20T00:00:00Z'], ['DONE', '2026-10-21T06:00:00Z']]);
  // Sunday evening in UTC is already Monday, and the next week, in Auckland.
  await walk(web, [['IN_PROGRESS', '2026-10-15T00:00:00Z'], ['DONE', '2026-10-18T20:00:00Z']]);
  // Just before and just after the end of the period, on local time.
  await walk(web, [['IN_PROGRESS', '2026-11-20T00:00:00Z'], ['DONE', '2026-11-22T10:59:00Z']]);
  await walk(web, [['IN_PROGRESS', '2026-11-20T00:00:00Z'], ['DONE', '2026-11-22T11:01:00Z']]);
  await walk(api, [['BACKLOG', '2026-10-10T00:00:00Z'], ['DONE', '2026-10-12T00:00:00Z']]);
  await walk(api, [['TODO', '2026-10-10T00:00:00Z'], ['IN_PROGRESS', '2026-10-11T00:00:00Z'], ['CANCELED', '2026-10-12T00:00:00Z']]);
  await walk(api, [['TODO', '2026-10-10T00:00:00Z']]);
  const archived = await walk(api, [['IN_PROGRESS', '2026-10-10T00:00:00Z'], ['DONE', '2026-10-30T00:00:00Z']]);
  await tasks.archive(at(boss, '2026-10-31T00:00:00Z'), archived.id);
  await walk(gone, [['IN_PROGRESS', '2026-10-10T00:00:00Z'], ['DONE', '2026-10-11T00:00:00Z']]);

  const sprint = await sprints.create(at(boss, '2026-10-24T00:00:00Z'), { projectId: web, name: 'S1', goal: '', startsOn: '2026-10-26', endsOn: '2026-11-06' });
  const planned = await walk(web, [['TODO', '2026-10-25T00:00:00Z']], { sprintId: sprint.id, estimate: 5 });
  await walk(web, [['TODO', '2026-10-25T00:00:00Z']], { sprintId: sprint.id, estimate: 3 });
  await sprints.start(at(boss, '2026-10-26T00:00:00Z'), sprint.id, sprint.version);
  await tasks.update(at(boss, '2026-10-28T00:00:00Z'), planned.id, { status: 'DONE', version: (await tasks.get(at(boss, '2026-10-28T00:00:00Z'), planned.id)).version });
  await sprints.complete(at(boss, '2026-11-06T00:00:00Z'), sprint.id, { moveOpenTasksTo: null, version: (await boss.ok<SprintDetail>('GET', `/sprints/${sprint.id}`)).version });

  for (const projectId of [web, api]) {
    for (const [name, isProduction] of [['production', true], ['staging', false]] as const) await boss.ok('POST', '/environments', { projectId, name, isProduction });
    const { token } = await boss.ok<{ token: string }>('POST', '/ingestion-tokens', { projectId, name: 'CI' });
    const release = async (day: string, sha: string[], status = 'SUCCEEDED', environment = 'production') => (await new Client().send<{ id: string }>('POST', '/ingest/deployments', {
      environment, source: 'test', externalId: randomUUID(), commitSha: sha[0], workflowName: 'Deploy', status, startedAt: `${day}T10:00:00Z`, finishedAt: `${day}T10:30:00Z`,
      commits: sha.map((s, i) => ({ sha: s, committedAt: `2026-10-0${i + 1}T10:30:00Z`, subject: 'Change' })),
    }, { Authorization: `Bearer ${token}` })).body.id;
    await release('2026-10-06', ['aaaaaaa'], 'SUCCEEDED', 'staging');
    await release('2026-10-07', ['aaaaaaa', 'bbbbbbb'], 'FAILED');
    await release('2026-10-08', ['aaaaaaa', 'bbbbbbb']);
    // "bbbbbbb" is released a second time. Its lead time ends at the first release.
    const broken = await release('2026-10-18', ['ccccccc', 'bbbbbbb']);
    if (projectId === web) {
      await boss.ok('POST', `/deployments/${broken}/failure`, { detectedAt: '2026-10-18T11:00:00Z' });
      await boss.ok('POST', `/deployments/${broken}/recovery`, { recoveredAt: '2026-10-18T14:00:00Z' });
    }
  }
  await boss.ok('DELETE', `/projects/${gone}`);
  await rebuildAll();
  expect(await buildMarts(testEnv.MIGRATION_DATABASE_URL, testEnv.ANALYTICS_DATABASE_URL, [boss.ws, other.ws])).toEqual([]);
}, 60_000);
afterAll(() => closeAnalytics());

const close = (a: number | null, b: number | null) => { if (a === null || b === null) expect(a).toBe(b); else expect(a).toBeCloseTo(b, 6); };

describe.each([['all projects', () => ''], ['one project', () => `&projectId=${web}`]])('live pages and marts agree for %s', (_, filter) => {
  test('on throughput and cycle time', async () => {
    const [live, flow, tasksDone] = await Promise.all([boss.ok<CycleTime>('GET', `/insights/cycle-time?${period}${filter()}`), boss.ok<FlowTrend>('GET', `/analytics/flow?${period}${filter()}`), boss.ok<Throughput>('GET', `/analytics/throughput?${period}${filter()}`)]);
    expect(live.finished).toBeGreaterThan(4);
    expect([flow.finished, flow.measured, tasksDone.finished]).toEqual([live.finished, live.measured, live.finished]);
    close(flow.medianHours, live.medianHours);
    close(flow.p85Hours, live.p85Hours);
    expect(tasksDone.periods.map((p) => [p.start, p.finished])).toEqual(live.weekly.map((w) => [w.weekStart, w.finished]));
    flow.periods.forEach((p, i) => close(p.medianHours, live.weekly[i]!.medianHours));
  });
  test('on the four delivery metrics', async () => {
    const [live, marts] = await Promise.all([boss.ok<DeliveryMetrics>('GET', `/deployment-metrics?${period}${filter()}`), boss.ok<DeliveryTrend>('GET', `/analytics/delivery?${period}${filter()}`)]);
    expect(live.successful).toBeGreaterThan(1);
    expect([marts.successful, marts.failedInProduction]).toEqual([live.successful, live.failedInProduction]);
    for (const key of ['perWeek', 'leadTimeHours', 'changeFailureRate', 'restoreHours'] as const) close(marts[key], live[key]);
    expect(marts.periods.map(({ start, successful, causedFailure, failedRuns }) => ({ weekStart: start, successful, causedFailure, failedRuns }))).toEqual(live.weekly);
  });
});

test('values worked out by hand', async () => {
  const r = await boss.ok<Throughput>('GET', `/analytics/throughput?${period}&projectId=${web}`);
  // Weeks from October 5: one; none; the reopened task and the one from "Sunday"; the sprint task; none; none; the one just before the end.
  expect(r.periods.map((p) => p.finished)).toEqual([1, 0, 2, 1, 0, 0, 1]);
  // Open at the end of each week. The third week ends with the two sprint tasks, created on its Sunday. The last week has the spilled sprint task and the task finished one minute after midnight.
  expect(r.periods.map((p) => p.open)).toEqual([0, 1, 2, 1, 1, 1, 2]);
  const flow = await boss.ok<FlowTrend>('GET', `/analytics/flow?${period}&projectId=${web}`);
  expect(flow.sprints).toEqual([expect.objectContaining({ name: 'S1', completedOn: '2026-11-06', plannedPoints: 8, completedPoints: 5, spilled: 1, addedLater: 0 })]);
});

test('filters by team, uses months for long periods, and never shows another workspace', async () => {
  const names = async (query: string) => (await boss.ok<Throughput>('GET', `/analytics/throughput?${period}${query}`)).projects.map((p) => p.name);
  expect(await names('')).toEqual(['API', 'Web']);
  expect(await names(`&teamId=${teamId}`)).toEqual(['Web']);
  const year = await boss.ok<FlowTrend>('GET', '/analytics/flow?from=2026-01-01&to=2026-12-31');
  expect([year.unit, year.periods.length, year.periods[9]!.start]).toEqual(['month', 12, '2026-10-01']);
  const stranger = await owner();
  const foreign = await stranger.ok<Throughput>('GET', `/analytics/throughput?${period}&projectId=${web}`);
  expect([foreign.projects, foreign.finished]).toEqual([[], 0]);
  expect((await boss.ok<Freshness>('GET', '/analytics/freshness')).extractedAt).not.toBeNull();
});
