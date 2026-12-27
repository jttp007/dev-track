import type { Request, Response } from 'express';
import { config } from '../../platform/config.ts';
import { SESSION_MAX_AGE } from './service.ts';

const NAME = 'dt_session';
const options = { httpOnly: true, secure: config.COOKIE_SECURE, sameSite: 'lax', path: '/api' } as const;

export const readSessionCookie = (req: Request) =>
  req.get('cookie')?.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${NAME}=`))?.slice(NAME.length + 1);
export const setSessionCookie = (res: Response, token: string) => res.cookie(NAME, token, { ...options, maxAge: SESSION_MAX_AGE });
export const clearSessionCookie = (res: Response) => res.clearCookie(NAME, options);
