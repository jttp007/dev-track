import { createServer } from 'node:http';
import { createApp } from './app.ts';
import { closeAnalytics } from './platform/analytics.ts';
import { config } from './platform/config.ts';
import { db } from './platform/db.ts';
import { logger } from './platform/logger.ts';
import { serveMetrics } from './platform/metrics.ts';
import { connectRedis, redis } from './platform/redis.ts';

await connectRedis();
const server = createServer({ headersTimeout: 15_000, requestTimeout: 30_000, keepAliveTimeout: 65_000, maxHeaderSize: 16_384 }, createApp());
server.listen(config.API_PORT, config.API_HOST, () => logger.info({ port: config.API_PORT }, 'API listening'));

serveMetrics(() => Promise.resolve(server.listening));

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    logger.info({ signal }, 'shutting down');
    const force = setTimeout(() => process.exit(1), 10_000).unref();
    server.close(async () => {
      redis.disconnect();
      await Promise.all([db.$disconnect(), closeAnalytics()]);
      clearTimeout(force);
    });
    server.closeIdleConnections();
  });
}
