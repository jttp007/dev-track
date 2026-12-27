import { randomUUID } from 'node:crypto';
import { expect, test, vi } from 'vitest';
import { csvLine } from '../src/modules/reports/csv.ts';
import { db } from '../src/platform/db.ts';
import { limit, RateLimited } from '../src/platform/rate-limit.ts';
import { redis } from '../src/platform/redis.ts';
import { password, signUp } from './helpers.ts';

test('a rate limit stops the next attempt, and a strict one still counts without Redis', async () => {
  const key = `test:${randomUUID()}`;
  for (let i = 0; i < 3; i++) await limit(key, 3, true);
  await expect(limit(key, 3, true)).rejects.toThrow(RateLimited);
  const away = vi.spyOn(redis, 'multi').mockReturnValue({ set: () => ({ incr: () => ({ ttl: () => ({ exec: () => Promise.reject(new Error('away')) }) }) }) } as never);
  for (let i = 0; i < 3; i++) await limit(`${key}:away`, 3, true);
  await expect(limit(`${key}:away`, 3, true)).rejects.toThrow(RateLimited);
  await limit(`${key}:away`, 3, false);
  away.mockRestore();
});

test('the database holds hashes only: no password and no session token', async () => {
  const client = await signUp();
  const [user, sessions] = await Promise.all([db.user.findUniqueOrThrow({ where: { id: client.me.id } }), db.session.findMany({ where: { userId: client.me.id } })]);
  expect(JSON.stringify(user)).toContain('$argon2id$');
  expect(JSON.stringify([user, sessions])).not.toContain(password);
  expect(JSON.stringify(sessions)).not.toContain(client.cookie.split('=')[1]);
});

test('text in a CSV file cannot become a formula', () => {
  expect(csvLine(['=1+1', '@x', 'a,"b"', -5, null])).toBe(`'=1+1,'@x,"a,""b""",-5,\r\n`);
});
