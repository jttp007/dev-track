import { createServer } from 'node:http';
import type { Express } from 'express';
import { collectDefaultMetrics, Counter, Gauge, Histogram, register } from 'prom-client';
import { config } from './config.ts';
import { logger } from './logger.ts';

collectDefaultMetrics();
const requests = new Histogram({ name: 'devtrack_http_request_seconds', help: 'Time to answer a request', labelNames: ['route', 'status'], buckets: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5] });
export const eventsHandled = new Counter({ name: 'devtrack_events_handled_total', help: 'Events handled by a consumer', labelNames: ['consumer', 'result'] });
export const jobsDone = new Counter({ name: 'devtrack_jobs_total', help: 'Jobs run', labelNames: ['queue', 'result'] });
export const queueDepth = new Gauge({ name: 'devtrack_queue_depth', help: 'Messages or jobs that wait or failed', labelNames: ['queue', 'state'] });
export const outboxAge = new Gauge({ name: 'devtrack_outbox_oldest_seconds', help: 'Age of the oldest event that is not published yet' });

/** Labels by route pattern: an ID in a label would create a new time series for every record. */
export const observeHttp = (app: Express) =>
  app.use((_req, res, next) => {
    const stop = requests.startTimer();
    res.on('finish', () => stop({ route: (res.locals.route as string | undefined) ?? 'other', status: String(res.statusCode) }));
    next();
  });

/** A separate listener, so metrics can never be reached through the public address. */
export function serveMetrics(ready: () => Promise<boolean>) {
  if (!config.METRICS_PORT) return undefined;
  return createServer((req, res) => {
    const answer = async () => {
      if (req.url === '/metrics') return res.setHeader('Content-Type', register.contentType).end(await register.metrics());
      if (req.url === '/health/live') return res.end('ok');
      if (req.url === '/health/ready') return res.writeHead((await ready()) ? 200 : 503).end();
      return res.writeHead(404).end();
    };
    answer().catch(() => res.writeHead(500).end());
  }).listen(config.METRICS_PORT, config.API_HOST, () => logger.info({ port: config.METRICS_PORT }, 'metrics listening'));
}
