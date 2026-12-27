import { Redis } from 'ioredis';
import { config } from './config.ts';
import { logger } from './logger.ts';

/** For optional work inside a request: it fails at once when Redis is away, so the request can go on without it. */
export const redis = new Redis(config.REDIS_URL, {
  keyPrefix: `${config.QUEUE_PREFIX}:`, lazyConnect: true, enableOfflineQueue: false, maxRetriesPerRequest: 1, commandTimeout: 250, connectTimeout: 2000,
  retryStrategy: (times) => Math.min(times * 200, 3000),
});
let down = false;
redis.on('error', (error) => {
  if (!down) logger.warn({ err: error }, 'Redis is unavailable; continuing without it');
  down = true;
});
redis.on('ready', () => {
  if (down) logger.info('Redis is available again');
  down = false;
});
export const connectRedis = () => redis.connect().catch(() => undefined);

/** One Redis hash per workspace: a single DEL drops every variant. */
export async function cached<T>(name: string, field: string, seconds: number, load: () => Promise<T>): Promise<T> {
  const hit = await redis.hget(name, field).catch(() => null);
  if (hit) return JSON.parse(hit) as T;
  const value = await load();
  await redis.multi().hset(name, field, JSON.stringify(value)).expire(name, seconds).exec().catch(() => undefined);
  return value;
}
export const drop = (name: string) => redis.del(name);
