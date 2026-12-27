import { userInfo } from 'node:os';
import { consumers } from './consumers.ts';
import { reindexAll } from './modules/assistant/indexer.ts';
import { rebuildAll } from './modules/insights/service.ts';
import { retryDead } from './platform/broker.ts';
import { db } from './platform/db.ts';
import { closeQueues, queue, queueNames, type QueueName } from './platform/jobs.ts';
import { logger } from './platform/logger.ts';
import { redis } from './platform/redis.ts';

/** Commands for the person who operates DevTrack: npm run ops -- <command> <name>. */
const [command, name = ''] = process.argv.slice(2);
const names = consumers.map((c) => c.name);
try {
  if (command === 'retry-dead' && names.includes(name)) {
    console.log(`${await retryDead(name)} messages returned to "${name}"`);
  } else if (command === 'retry-jobs' && queueNames.includes(name as QueueName)) {
    const jobs = await queue(name as QueueName).getFailed();
    await Promise.all(jobs.map((job) => job.retry('failed', { resetAttemptsMade: true })));
    console.log(`${jobs.length} failed jobs returned to "${name}"`);
  } else if (command === 'rebuild-spans') {
    console.log(`${await rebuildAll()} status periods calculated again from the history`);
  } else if (command === 'reindex') {
    const { indexed, unchanged, removed } = await reindexAll();
    console.log(`Search index of the assistant: ${indexed} records written, ${unchanged} unchanged, ${removed} old entries removed`);
  } else {
    console.error(`Use one of:\n  retry-dead <${names.join('|')}>\n  retry-jobs <${queueNames.join('|')}>\n  rebuild-spans\n  reindex`);
    process.exitCode = 1;
  }
  if (!process.exitCode) logger.info({ command, name, by: userInfo().username }, 'operator command');
} finally {
  await closeQueues();
  redis.disconnect();
  await db.$disconnect();
}
