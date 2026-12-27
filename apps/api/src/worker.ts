import { closeQueues } from './platform/jobs.ts';
import { db } from './platform/db.ts';
import { logger } from './platform/logger.ts';
import { serveMetrics } from './platform/metrics.ts';
import { redis } from './platform/redis.ts';
import { runWorker } from './run-worker.ts';

const stop = await runWorker();
logger.info('worker started');
// Ready means that it can reach its database. Without RabbitMQ or Redis it waits, and a restart would not help.
serveMetrics(() => db.$queryRaw`SELECT 1`.then(() => true, () => false));

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    logger.info({ signal }, 'shutting down');
    // Unfinished messages and jobs are delivered again, so leaving after a while is safe.
    setTimeout(() => process.exit(1), 15_000).unref();
    void stop().then(closeQueues).then(() => { redis.disconnect(); return db.$disconnect(); }).then(() => process.exit(0));
  });
}
