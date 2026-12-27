import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import type { SystemStatus } from '@devtrack/shared';
import { deadQueueName, queueName, type Broker } from '../../platform/broker.ts';
import { config } from '../../platform/config.ts';
import { db } from '../../platform/db.ts';
import { queue, queueNames } from '../../platform/jobs.ts';
import { outboxAge, queueDepth } from '../../platform/metrics.ts';
import { redis } from '../../platform/redis.ts';
import * as repo from './repository.ts';

type Queues = SystemStatus['queues'];
interface Beat { broker: boolean; redis: boolean; queues: Queues }
const BEAT_MS = 10_000;
/** Three missed beats mean that the worker stopped. */
const FRESH_MS = 3 * BEAT_MS + 5000;

/** The worker sees RabbitMQ and the job queues; the API does not connect to them. So the worker writes down what it sees. */
export function startHeartbeat(broker: Broker, consumerNames: string[]) {
  const id = `${hostname()}-${process.pid}-${randomUUID().slice(0, 4)}`;
  const beat = async () => {
    const redisUp = await redis.ping().then(() => true, () => false);
    const events = broker.connected() ? await Promise.all(consumerNames.map(async (name) => ({ name, kind: 'events' as const, waiting: await broker.depth(queueName(name)), failed: await broker.depth(deadQueueName(name)) }))).catch(() => []) : [];
    const jobs = redisUp ? await Promise.all(queueNames.map(async (name) => {
      const counts = await queue(name).getJobCounts('waiting', 'active', 'failed');
      return { name, kind: 'jobs' as const, waiting: (counts.waiting ?? 0) + (counts.active ?? 0), failed: counts.failed ?? 0 };
    })).catch(() => []) : [];
    const queues: Queues = [...events, ...jobs];
    for (const q of queues) for (const state of ['waiting', 'failed'] as const) queueDepth.set({ queue: `${q.kind}.${q.name}`, state }, q[state]);
    outboxAge.set((await repo.outbox(db)).oldest ?? 0);
    await repo.beat(db, id, { broker: broker.connected(), redis: redisUp, queues } satisfies Beat);
  };
  const run = () => void beat().catch(() => undefined);
  run();
  const timer = setInterval(run, BEAT_MS);
  return () => clearInterval(timer);
}

export async function status(now: Date) {
  const started = performance.now();
  const outbox = await repo.outbox(db);
  const databaseMs = Math.round(performance.now() - started);
  const cache = await redis.ping().then(() => true, () => false);
  const workers = await repo.heartbeats(db, new Date(now.getTime() - FRESH_MS));
  const seen = workers[0]?.detail as unknown as Beat | undefined;
  const component = (name: string, ok: boolean | null, good: string, bad: string) => ({ name, state: ok === null ? 'UNKNOWN' : ok ? 'HEALTHY' : 'UNHEALTHY', detail: ok ? good : bad }) as SystemStatus['components'][number];
  return {
    checkedAt: now, version: config.APP_VERSION,
    components: [
      component('API', true, 'Answers this request', ''),
      component('Database', true, `Answered in ${databaseMs} ms`, ''),
      component('Redis', cache, 'Cache, rate limits and jobs work', 'Not reachable. Pages load without the cache, and jobs wait'),
      component('Worker', workers.length > 0, `${workers.length} running`, 'No sign of life for more than half a minute. Notifications, emails and reports wait'),
      component('RabbitMQ', seen ? seen.broker : null, 'Delivers events', seen ? 'Not reachable. Events wait in the database' : 'Only the worker can tell, and none is running'),
    ],
    queues: seen?.queues ?? [], outbox: { waiting: outbox.waiting, oldestSeconds: outbox.oldest },
  };
}
