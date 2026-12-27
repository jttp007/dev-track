import { AppError } from './errors.ts';
import { redis } from './redis.ts';

export class RateLimited extends AppError {
  readonly retryAfter: number;
  constructor(retryAfter: number) {
    super(429, 'rate_limited', `Too many attempts. Try again in ${retryAfter} seconds`);
    this.retryAfter = retryAfter;
  }
}

const WINDOW = 60;
const windows = new Map<string, { count: number; resetsAt: number }>();

/** Fixed window, counted in this process only. */
function limitInMemory(key: string, max: number): void {
  const now = Date.now();
  if (windows.size > 10_000) for (const [k, w] of windows) if (w.resetsAt <= now) windows.delete(k);
  let window = windows.get(key);
  if (!window || window.resetsAt <= now) windows.set(key, (window = { count: 0, resetsAt: now + WINDOW * 1000 }));
  if (++window.count > max) throw new RateLimited(Math.ceil((window.resetsAt - now) / 1000));
}

/** Fixed window shared by all processes. Without Redis, `strict` limits are counted here instead and others are skipped. */
export async function limit(key: string, max: number, strict: boolean): Promise<void> {
  const name = `limit:${key}`;
  const replies = await redis.multi().set(name, 0, 'EX', WINDOW, 'NX').incr(name).ttl(name).exec().catch(() => null);
  if (!replies) {
    if (strict) limitInMemory(key, max);
    return;
  }
  if (Number(replies[1]![1]) > max) throw new RateLimited(Math.max(1, Number(replies[2]![1])));
}
