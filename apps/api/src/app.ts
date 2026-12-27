import { randomUUID } from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { readSessionCookie } from './modules/auth/cookie.ts';
import { authenticate } from './modules/auth/service.ts';
import { authenticateToken } from './modules/deployments/service.ts';
import { forget } from './modules/overview/service.ts';
import { docs } from './modules/system/docs.ts';
import { authorize } from './modules/workspaces/service.ts';
import { config } from './platform/config.ts';
import { db } from './platform/db.ts';
import { AppError } from './platform/errors.ts';
import { mount } from './platform/http.ts';
import { observeHttp } from './platform/metrics.ts';
import { logger } from './platform/logger.ts';
import { limit, RateLimited } from './platform/rate-limit.ts';
import { routes } from './routes.ts';

export function createApp() {
  const app = express();
  app.set('trust proxy', config.TRUST_PROXY);
  app.disable('etag');

  app.use((req, res, next) => {
    // A client's own request ID is ignored: it could be used to confuse the logs.
    const requestId = (res.locals.requestId = randomUUID());
    res.set('X-Request-Id', requestId);
    const started = performance.now();
    res.on('finish', () => {
      const { route, workspaceId } = res.locals as { route?: string; workspaceId?: string };
      logger[res.statusCode >= 500 ? 'error' : 'info']({ requestId, route: route ?? 'unmatched', status: res.statusCode, ms: Math.round(performance.now() - started), workspaceId }, 'request');
    });
    next();
  });
  app.use(helmet());

  observeHttp(app);

  app.get('/health/live', (_req, res) => void res.json({ status: 'ok' }));
  app.get('/health/ready', async (_req, res) => {
    const ok = await db.$queryRaw`SELECT 1`.then(() => true, () => false);
    res.status(ok ? 200 : 503).json({ status: ok ? 'ok' : 'unavailable' });
  });

  app.use(docs(routes));

  const api = express.Router();
  api.use((_req, res, next) => {
    // Every answer depends on the session.
    res.set('Cache-Control', 'no-store');
    next();
  });
  mount(api, routes, {
    limit: (req) => limit(`auth:${req.ip}`, config.AUTH_RATE_LIMIT_PER_MINUTE, true),
    authenticate: (req, now) => authenticate(readSessionCookie(req), now),
    authenticateToken: async (req, requestId, now) => {
      await limit(`ingest:${req.ip}`, 300, false);
      const machine = await authenticateToken(req.get('authorization'), requestId, now);
      await limit(`token:${machine.ctx.actor.id}`, 120, false);
      return machine;
    },
    pace: (session) => limit(`user:${session.user.id}`, config.RATE_LIMIT_PER_MINUTE, false),
    authorize,
    changed: forget,
  });
  app.use('/api/v1', api);

  app.use(() => {
    throw new AppError(404, 'not_found', 'There is nothing at this address');
  });
  app.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(error);
    const requestId = res.locals.requestId as string;
    const known = error instanceof AppError ? error : new AppError(500, 'internal_error', 'Something went wrong on our side');
    if (known !== error) logger.error({ requestId, err: error }, 'unexpected error');
    if (known instanceof RateLimited) res.set('Retry-After', String(known.retryAfter));
    res.status(known.status).type('application/problem+json').send(
      JSON.stringify({ type: `/problems/${known.code.replaceAll('_', '-')}`, title: known.message, status: known.status, code: known.code, requestId, errors: known.errors }),
    );
  });
  return app;
}
