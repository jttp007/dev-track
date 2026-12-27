import { Queue, Worker, type JobsOptions } from 'bullmq';
import { config } from './config.ts';
import { logger } from './logger.ts';
import { jobsDone } from './metrics.ts';

/** Instructions for exactly one handler. Facts for many listeners go through RabbitMQ (docs/adr/0004). */
export const queueNames = ['email', 'reports', 'index', 'schedule'] as const;
export type QueueName = (typeof queueNames)[number];
const connection = { url: config.REDIS_URL };
const queues = new Map<QueueName, Queue>();
const FIRST_DELAY = config.NODE_ENV === 'test' ? 50 : 5000;

export const queue = (name: QueueName) => {
  let found = queues.get(name);
  if (!found) {
    const defaultJobOptions: JobsOptions = {
      attempts: 5, backoff: { type: 'exponential', delay: FIRST_DELAY },
      // A finished job keeps its ID for a week, which is what makes a repeated request for the same job harmless.
      removeOnComplete: { age: 7 * 86_400 }, removeOnFail: false,
    };
    queues.set(name, (found = new Queue(name, { connection, prefix: config.QUEUE_PREFIX, defaultJobOptions })));
    found.on('error', (error) => logger.debug({ err: error }, 'job queue is unavailable'));
  }
  return found;
};

export interface JobData { requestId: string; [key: string]: string }
/** `id` names the work, not the attempt: adding it twice does it once. BullMQ does not allow ":" in it. */
export const enqueue = (name: QueueName, id: string, data: JobData) => queue(name).add(name, data, { jobId: id.replaceAll(':', '_') });

export function startJobs(name: QueueName, handle: (data: JobData, lastAttempt: boolean) => Promise<void>, concurrency = 5): Worker {
  const worker = new Worker(name, async (job) => {
    await handle(job.data as JobData, job.attemptsMade + 1 >= (job.opts.attempts ?? 1));
  }, { connection, prefix: config.QUEUE_PREFIX, concurrency });
  worker.on('completed', () => jobsDone.inc({ queue: name, result: 'done' }));
  worker.on('failed', () => jobsDone.inc({ queue: name, result: 'failed' }));
  worker.on('completed', (job) => logger.info({ queue: name, jobId: job.id, requestId: (job.data as JobData).requestId }, 'job done'));
  worker.on('failed', (job, error) => logger.warn({ queue: name, jobId: job?.id, requestId: (job?.data as JobData | undefined)?.requestId, attempt: job?.attemptsMade, err: error }, 'job failed'));
  let quiet = false;
  worker.on('error', (error) => { if (!quiet) logger.warn({ queue: name, err: error }, 'job worker is waiting for Redis'); quiet = true; });
  worker.on('ready', () => { quiet = false; });
  return worker;
}

export const closeQueues = () => Promise.allSettled([...queues.values()].map((q) => q.close()));
