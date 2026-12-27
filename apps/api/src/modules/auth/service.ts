import { createHash, randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import { db, isUniqueViolation } from '../../platform/db.ts';
import { AppError, invalidField } from '../../platform/errors.ts';
import type { Session } from '../../platform/http.ts';
import * as repo from './repository.ts';

const DAY = 86_400_000;
export const SESSION_MAX_AGE = 30 * DAY;
const SESSION_IDLE = 7 * DAY;
const TOUCH_INTERVAL = 5 * 60_000;

export const newToken = () => randomBytes(32).toString('base64url');
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
export const hashPassword = (password: string) => argon2.hash(password);
// Verified for unknown emails too, so the response time does not reveal which accounts exist.
const dummyHash = hashPassword('no account has this password');

export const unauthenticated = () => new AppError(401, 'unauthenticated', 'Sign in to continue');

export async function signUp(input: { name: string; email: string; password: string }, now: Date) {
  const passwordHash = await hashPassword(input.password);
  try {
    const user = await repo.createUser(db, { name: input.name, email: input.email, passwordHash, createdAt: now });
    return startSession(user.id, now);
  } catch (error) {
    if (isUniqueViolation(error)) throw invalidField('email', 'An account with this email already exists');
    throw error;
  }
}

export async function signIn(input: { email: string; password: string }, now: Date) {
  const user = await repo.findUserByEmail(db, input.email);
  const valid = await argon2.verify(user?.passwordHash ?? (await dummyHash), input.password);
  if (!user || !valid || user.deactivatedAt) throw new AppError(401, 'unauthenticated', 'The email or password is not correct');
  await repo.deleteExpiredSessions(db, user.id, now);
  return startSession(user.id, now);
}

async function startSession(userId: string, now: Date) {
  const token = newToken();
  await repo.createSession(db, { userId, tokenHash: hashToken(token), lastSeenAt: now, expiresAt: new Date(now.getTime() + SESSION_MAX_AGE) });
  return { token, userId };
}

export async function authenticate(token: string | undefined, now: Date): Promise<Session> {
  const session = token ? await repo.findSession(db, hashToken(token)) : null;
  if (!session || session.user.deactivatedAt) throw unauthenticated();
  const idle = now.getTime() - session.lastSeenAt.getTime();
  if (session.expiresAt <= now || idle > SESSION_IDLE) {
    await repo.deleteSession(db, session.id);
    throw unauthenticated();
  }
  if (idle > TOUCH_INTERVAL) await repo.touchSession(db, session.id, now);
  const { id, name, email } = session.user;
  return { id: session.id, user: { id, name, email } };
}

export const signOut = (session: Session) => repo.deleteSession(db, session.id);
export const rename = (userId: string, name: string) => repo.updateUser(db, userId, { name });

export async function changePassword(session: Session, input: { currentPassword: string; newPassword: string }) {
  const user = await repo.findUser(db, session.user.id);
  if (!(await argon2.verify(user.passwordHash, input.currentPassword))) throw invalidField('currentPassword', 'This is not your current password');
  await repo.updateUser(db, user.id, { passwordHash: await hashPassword(input.newPassword) });
  await repo.deleteOtherSessions(db, user.id, session.id);
}
