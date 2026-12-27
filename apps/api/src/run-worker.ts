import { randomUUID } from 'node:crypto';
import { consumers } from './consumers.ts';
import { cleanOutbox } from './modules/activity/service.ts';
import { runIndexJob } from './modules/assistant/indexer.ts';
import { startRelay } from './modules/activity/relay.ts';
import { remind, sendEmail } from './modules/notifications/service.ts';
import { build } from './modules/reports/service.ts';
import { startHeartbeat } from './modules/system/service.ts';
import { startBroker, type Consumer } from './platform/broker.ts';
import { queue, startJobs, type JobData } from './platform/jobs.ts';
import { connectRedis } from './platform/redis.ts';

async function onSchedule({ task }: JobData) {
  if (task === 'reminders') await remind(new Date(), randomUUID());
  if (task === 'cleanup') await cleanOutbox(new Date());
}

/** Relay, consumers and jobs in one process. Several can run at once: the relay holds a lock, and queues share the work. */
export async function runWorker(active: Consumer[] = consumers): Promise<() => Promise<void>> {
  await connectRedis();
  const broker = await startBroker(consumers, active);
  const stopRelay = startRelay(broker);
  const stopHeartbeat = startHeartbeat(broker, consumers.map((c) => c.name));
  const workers = [startJobs('email', sendEmail), startJobs('reports', build, 2), startJobs('index', runIndexJob), startJobs('schedule', onSchedule, 1)];
  // The same ID in every process gives one schedule, not one per worker. It is stored once Redis can be reached.
  const schedule = (task: string, minutes: number) => queue('schedule').upsertJobScheduler(task, { every: minutes * 60_000 }, { name: task, data: { task }, opts: { removeOnComplete: 20, removeOnFail: 100 } });
  void Promise.all([schedule('reminders', 15), schedule('cleanup', 24 * 60)]).catch(() => undefined);
  return async () => {
    stopHeartbeat();
    await stopRelay();
    await broker.stop();
    await Promise.allSettled(workers.map((w) => w.close()));
  };
}
