import { randomUUID } from 'node:crypto';
import { generateNKeysBetween } from 'fractional-indexing';
import type { TaskStatus } from '@devtrack/shared';
import type { Ctx } from '../src/platform/context.ts';
import { db } from '../src/platform/db.ts';
import { overview } from '../src/modules/overview/service.ts';
import * as projects from '../src/modules/projects/service.ts';
import { connectRedis, redis } from '../src/platform/redis.ts';
import { search } from '../src/modules/search/service.ts';
import * as tasks from '../src/modules/tasks/service.ts';
import * as workspaces from '../src/modules/workspaces/service.ts';

/** Times the main reads with 10,000 tasks in one project. Creates its own workspace; run it against a throwaway database. */
const COUNT = 10_000;
const now = new Date();
const user = await db.user.create({ data: { name: 'Load', email: `${randomUUID()}@example.com`, passwordHash: 'none' } });
const workspace = await workspaces.create(user.id, { name: 'Load test', timeZone: 'UTC' }, randomUUID(), now);
const ctx: Ctx = { requestId: randomUUID(), now, actor: { type: 'USER', id: user.id }, workspace };
const project = await projects.create(ctx, { key: 'LOAD', name: 'Load', description: '', status: 'ACTIVE', teamId: null, startDate: null, targetDate: null });
const statuses: TaskStatus[] = ['BACKLOG', 'BACKLOG', 'TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE', 'DONE', 'DONE', 'DONE', 'CANCELED'];
const words = ['invoice', 'login', 'report', 'search', 'cache', 'export', 'button', 'webhook', 'ledger', 'photo'];
const ranks = generateNKeysBetween(null, null, COUNT);
const rows = ranks.map((rank, i) => {
  const status = statuses[i % 10]!;
  const createdAt = new Date(now.getTime() - (i % 120) * 86_400_000);
  return {
    workspaceId: workspace.id, projectId: project.id, number: i + 1, rank, title: `Fix the ${words[i % 10]} in area ${i}`, description: `${words[(i * 7) % 10]} text `.repeat(20), status, priority: 'MEDIUM' as const, type: 'BUG' as const,
    estimate: i % 8, dueDate: i % 4 ? null : new Date(now.getTime() + ((i % 60) - 30) * 86_400_000), assigneeId: i % 3 ? user.id : null, createdById: user.id, createdAt, updatedAt: createdAt, completedAt: status === 'DONE' ? createdAt : null,
  };
});
for (let i = 0; i < COUNT; i += 1000) await db.task.createMany({ data: rows.slice(i, i + 1000) });

redis.disconnect();
const page = { sort: '-updatedAt', limit: 50, archived: 'false' } as const;
const reads: Record<string, () => Promise<unknown>> = {
  'board, 50 cards per column': () => tasks.board(ctx, { projectId: project.id, perColumn: 50 }),
  'task list, first page': () => tasks.list(ctx, { projectId: project.id, ...page }),
  'task list, filtered by text': () => tasks.list(ctx, { projectId: project.id, q: 'invoice', ...page }),
  overview: () => overview(ctx),
  search: () => search(ctx, 'webhook area'),
};
for (const [name, read] of [...Object.entries(reads), ['overview, from the cache', reads.overview!] as const]) {
  // Redis is connected only for the last line, so the others show the database.
  if (name.endsWith('cache')) await connectRedis();
  await read();
  const times: number[] = [];
  for (let i = 0; i < 40; i++) {
    const start = performance.now();
    await read();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  console.log(`${name.padEnd(30)} median ${times[20]!.toFixed(0)} ms, 95th percentile ${times[37]!.toFixed(0)} ms`);
}
redis.disconnect();
await db.$disconnect();
