import pg from 'pg';
import { config } from './config.ts';
import { AppError } from './errors.ts';
import { logger } from './logger.ts';

/** A pool of its own: slow reports can never take the connections that people need to work. */
const pool = config.ANALYTICS_DATABASE_URL ? new pg.Pool({ connectionString: config.ANALYTICS_DATABASE_URL, max: 4, connectionTimeoutMillis: 3000, idleTimeoutMillis: 30_000, query_timeout: 15_000 }) : null;
pool?.on('error', (err) => logger.warn({ err }, 'analytics connection lost'));

export async function analytics<T extends pg.QueryResultRow>(text: string, values: unknown[] = []): Promise<T[]> {
  const unavailable = () => new AppError(503, 'analytics_unavailable', 'Analytics is not available at the moment. Everything else works');
  if (!pool) throw unavailable();
  try {
    return (await pool.query<T>(text, values)).rows;
  } catch (err) {
    logger.error({ err }, 'analytics query failed');
    throw unavailable();
  }
}
export const closeAnalytics = () => pool?.end();
