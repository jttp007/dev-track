import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { config } from './config.ts';
import { AppError } from './errors.ts';

const sign = (payload: string) => createHmac('sha256', config.APP_SECRET).update(payload).digest('base64url').slice(0, 22);
/** Binds a cursor to the workspace, filters and sort order it was made for. */
export const scopeOf = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('base64url').slice(0, 16);

export function encodeCursor(scope: string, position: (string | null)[]): string {
  const payload = Buffer.from(JSON.stringify([scope, ...position])).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

export function decodeCursor(scope: string, cursor: string): (string | null)[] {
  const [payload = '', signature = ''] = cursor.split('.');
  const expected = Buffer.from(sign(payload));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) throw invalid();
  const [cursorScope, ...position] = JSON.parse(Buffer.from(payload, 'base64url').toString()) as (string | null)[];
  if (cursorScope !== scope) throw invalid();
  return position;
}

const invalid = () => new AppError(400, 'invalid_request', 'This page link is no longer valid', [{ path: 'cursor', message: 'Start again from the first page' }]);
