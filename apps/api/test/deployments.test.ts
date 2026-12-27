import { beforeAll, describe, expect, test } from 'vitest';
import type { RunningVersions, DeliveryMetrics, DeploymentDetail, DeploymentPage, IngestDeployment, SystemStatus } from '@devtrack/shared';
import { db } from '../src/platform/db.ts';
import { status } from '../src/modules/system/service.ts';
import { Client, events, join, makeProject, makeTask, owner } from './helpers.ts';

let boss: Client;
let project: { id: string; key: string };
let token: string;
let tokenId: string;
const base = { source: 'test', workflowName: 'Deploy', commitSha: 'a'.repeat(40), status: 'SUCCEEDED' as const };
const report = (body: Partial<IngestDeployment> & { externalId: string }, bearer = token) =>
  new Client().send<DeploymentDetail>('POST', '/ingest/deployments', { environment: 'production', startedAt: '2026-11-02T09:55:00Z', finishedAt: '2026-11-02T10:00:00Z', ...base, ...body }, { Authorization: `Bearer ${bearer}` });

async function setUp(c: Client) {
  const p = await makeProject(c);
  for (const [name, isProduction] of [['production', true], ['staging', false]]) await c.ok('POST', '/environments', { projectId: p.id, name, isProduction });
  const t = await c.ok<{ id: string; token: string }>('POST', '/ingestion-tokens', { projectId: p.id, name: 'CI' });
  return { project: p, ...t };
}
beforeAll(async () => {
  boss = await owner();
  ({ project, token, id: tokenId } = await setUp(boss));
});

describe('reporting a deployment', () => {
  test('appears once with steps, commits and tasks, however often it is sent', async () => {
    const task = await makeTask(boss, project.id);
    const body = {
      externalId: 'run-1', steps: [{ name: 'Tests', result: 'SUCCEEDED' as const, seconds: 61.5 }],
      commits: [{ sha: 'b'.repeat(40), committedAt: '2026-11-01T10:00:00Z', subject: `${task.key.toLowerCase()} fix it, see ${task.key} and X${task.key}` }, { sha: 'c'.repeat(40), committedAt: '2026-11-01T11:00:00Z', subject: `${project.key}-99999 does not exist` }],
    };
    const [first, second] = await Promise.all([report(body), report(body)]);
    expect([first.status, second.status, first.body.id === second.body.id]).toEqual([200, 200, true]);
    expect(first.body).toMatchObject({ commitCount: 2, taskCount: 1, tasks: [{ key: task.key }], steps: [{ name: 'Tests', seconds: 61.5 }], environment: { name: 'production', isProduction: true } });
    const history = await events(boss, first.body.id);
    expect(history.map((e) => [e.type, e.actorType, e.actorId])).toEqual([['deployment.finished', 'INTEGRATION', tokenId]]);
    expect((await boss.ok<DeploymentPage>('GET', `/deployments?taskId=${task.id}`)).items.map((d) => d.id)).toEqual([first.body.id]);
  });

  test('a late "running" does not undo the result', async () => {
    const running = { externalId: 'run-2', status: 'RUNNING' as const, finishedAt: null };
    expect((await report(running)).body.status).toBe('RUNNING');
    const done = (await report({ externalId: 'run-2', status: 'FAILED' })).body;
    expect((await report(running)).body.status).toBe('FAILED');
    expect((await events(boss, done.id)).map((e) => [e.type, (e.data as { status?: string }).status])).toEqual([['deployment.started', undefined], ['deployment.finished', 'FAILED']]);
  });

  test('refuses unknown, malformed and revoked tokens, unknown environments and contradictory times', async () => {
    const other = await boss.ok<{ id: string; token: string }>('POST', '/ingestion-tokens', { projectId: project.id, name: 'Old' });
    expect((await report({ externalId: 'x' }, other.token)).status).toBe(200);
    await boss.ok('DELETE', `/ingestion-tokens/${other.id}`);
    for (const bad of [other.token, 'dvt_unknownunknownunknownunknown', 'nonsense', boss.cookie]) expect((await report({ externalId: 'x' }, bad)).status).toBe(401);
    expect((await report({ externalId: 'x', environment: 'moon' })).status).toBe(422);
    expect((await report({ externalId: 'x', finishedAt: '2026-11-02T09:00:00Z' })).status).toBe(422);
    expect((await report({ externalId: 'x', runUrl: 'javascript:alert(1)' })).status).toBe(422);
    // The stored token is only a hash, and the token opens nothing else.
    expect(JSON.stringify(await db.ingestionToken.findMany({ where: { projectId: project.id } }))).not.toContain(token);
    expect((await new Client().send('GET', `/workspaces/${boss.ws}/tasks`, undefined, { Authorization: `Bearer ${token}` })).status).toBe(401);
  });

  test('a token reaches its own project only, even for a task key and an external ID of another project', async () => {
    const other = await owner();
    const theirs = await setUp(other);
    const mine = (await report({ externalId: 'same' })).body;
    const their = (await report({ externalId: 'same' }, theirs.token)).body;
    expect(their.id).not.toBe(mine.id);
    expect(their.project.id).toBe(theirs.project.id);
    expect((await other.fail('GET', `/deployments/${mine.id}`)).status).toBe(404);
  });
});

test('the four delivery metrics match values worked out by hand', async () => {
  const c = await owner();
  const { project: p, token: t } = await setUp(c);
  const ship = async (n: number, finishedAt: string, extra: Partial<IngestDeployment> = {}) =>
    (await report({ externalId: `m${n}`, startedAt: finishedAt, finishedAt, ...extra }, t)).body;
  const commit = (digit: string, committedAt: string) => ({ sha: digit.repeat(40), committedAt, subject: 'Work' });
  // Two weeks, Monday 2 November to Sunday 15 November 2026: four good production releases, two of which broke something.
  const first = await ship(1, '2026-11-02T12:00:00Z', { commits: [commit('1', '2026-11-02T02:00:00Z')] }); // 10 h
  await ship(2, '2026-11-05T12:00:00Z', { commits: [commit('1', '2026-11-02T02:00:00Z'), commit('2', '2026-11-04T12:00:00Z')] }); // 24 h; commit 1 was released before
  const third = await ship(3, '2026-11-10T12:00:00Z', { commits: [commit('3', '2026-11-08T12:00:00Z')] }); // 48 h
  await ship(4, '2026-11-15T23:59:00Z', { commits: [commit('4', '2026-11-15T21:59:00Z')] }); // 2 h
  // None of these count: a failed run, staging, and releases outside the period.
  await ship(5, '2026-11-11T12:00:00Z', { status: 'FAILED', commits: [commit('5', '2026-11-01T00:00:00Z')] });
  await ship(6, '2026-11-09T12:00:00Z', { environment: 'staging', commits: [commit('3', '2026-11-08T12:00:00Z')] });
  await ship(7, '2026-11-16T00:00:00Z');
  await ship(8, '2026-11-01T23:59:59Z');
  await c.ok('POST', `/deployments/${first.id}/failure`, { detectedAt: '2026-11-02T13:00:00Z' });
  await c.ok('POST', `/deployments/${first.id}/recovery`, { recoveredAt: '2026-11-02T14:00:00Z' }); // 1 h
  await c.ok('POST', `/deployments/${third.id}/failure`, { detectedAt: '2026-11-10T13:00:00Z' });
  await c.ok('POST', `/deployments/${third.id}/recovery`, { recoveredAt: '2026-11-10T18:00:00Z' }); // 5 h
  const metrics = await c.ok<DeliveryMetrics>('GET', `/deployment-metrics?projectId=${p.id}&from=2026-11-02&to=2026-11-15`);
  // Lead times 2, 10, 24, 48: the median is 17. Restore times 1 and 5: the median is 3.
  expect(metrics).toEqual({
    from: '2026-11-02', to: '2026-11-15', successful: 4, failedInProduction: 2, perWeek: 2, leadTimeHours: 17, changeFailureRate: 0.5, restoreHours: 3,
    weekly: [{ weekStart: '2026-11-02', successful: 1, causedFailure: 1, failedRuns: 0 }, { weekStart: '2026-11-09', successful: 1, causedFailure: 1, failedRuns: 1 }],
  });
  // The last success counts as running, not the failed run or the older ones.
  expect((await c.ok<RunningVersions>('GET', '/deployments/running')).items.map((d) => [d.environment.name, d.finishedAt])).toEqual([['production', '2026-11-16T00:00:00.000Z'], ['staging', '2026-11-09T12:00:00.000Z']]);
  const empty = await c.ok<DeliveryMetrics>('GET', '/deployment-metrics?from=2025-01-01&to=2025-01-07');
  expect([empty.perWeek, empty.leadTimeHours, empty.changeFailureRate, empty.restoreHours]).toEqual([null, null, null, null]);
});

test('a problem needs a successful production release, ends once, and only members record it', async () => {
  const good = (await report({ externalId: 'p1' })).body;
  const staging = (await report({ externalId: 'p2', environment: 'staging' })).body;
  const viewer = await join(boss, 'VIEWER');
  expect((await viewer.fail('POST', `/deployments/${good.id}/failure`, {})).status).toBe(403);
  expect((await boss.fail('POST', `/deployments/${staging.id}/failure`, {})).status).toBe(409);
  expect((await boss.fail('POST', `/deployments/${good.id}/recovery`, {})).status).toBe(409);
  expect((await boss.fail('POST', `/deployments/${good.id}/failure`, { detectedAt: '2026-11-02T09:59:00Z' })).status).toBe(422);
  await boss.ok('POST', `/deployments/${good.id}/failure`, {});
  await boss.ok('POST', `/deployments/${good.id}/recovery`, {});
  expect((await boss.fail('POST', `/deployments/${good.id}/failure`, {})).status).toBe(409);
});

test('the system status calls a worker without recent heartbeats unhealthy', async () => {
  const at = (s: SystemStatus | Awaited<ReturnType<typeof status>>, name: string) => s.components.find((c) => c.name === name)!.state;
  // Far in the future, so that a worker of another test does not count.
  const seenAt = new Date('2090-01-01T00:00:00Z');
  await db.workerHeartbeat.create({ data: { id: 'test-worker', seenAt, detail: { broker: false, redis: true, queues: [] } } });
  const soon = await status(new Date(seenAt.getTime() + 10_000));
  expect([at(soon, 'Database'), at(soon, 'Worker'), at(soon, 'RabbitMQ')]).toEqual(['HEALTHY', 'HEALTHY', 'UNHEALTHY']);
  const later = await status(new Date(seenAt.getTime() + 40_000));
  expect([at(later, 'Worker'), at(later, 'RabbitMQ')]).toEqual(['UNHEALTHY', 'UNKNOWN']);
  expect((await boss.ok<SystemStatus>('GET', '/system/status')).components.map((c) => c.name)).toEqual(['API', 'Database', 'Redis', 'Worker', 'RabbitMQ']);
  await db.workerHeartbeat.delete({ where: { id: 'test-worker' } });
});
