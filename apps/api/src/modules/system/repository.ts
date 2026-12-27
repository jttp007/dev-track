import type { Db, Prisma } from '../../platform/db.ts';

export const heartbeats = (db: Db, since: Date) => db.workerHeartbeat.findMany({ where: { seenAt: { gte: since } }, orderBy: { seenAt: 'desc' } });
export const beat = async (db: Db, id: string, detail: Prisma.InputJsonValue) => {
  const seenAt = new Date();
  await db.workerHeartbeat.upsert({ where: { id }, create: { id, seenAt, detail }, update: { seenAt, detail } });
  await db.workerHeartbeat.deleteMany({ where: { seenAt: { lt: new Date(seenAt.getTime() - 86_400_000) } } });
};
export const outbox = async (db: Db) => (await db.$queryRaw<{ waiting: number; oldest: number | null }[]>`
  SELECT count(*)::int AS waiting, extract(epoch FROM now() - min(e.occurred_at))::int AS oldest FROM outbox_messages o JOIN activity_events e ON e.id = o.event_id WHERE o.published_at IS NULL`)[0]!;
