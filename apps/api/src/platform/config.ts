import { z } from 'zod';

const Config = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().default(4000),
  // Only this computer by default. A container sets 0.0.0.0.
  API_HOST: z.string().default('127.0.0.1'),
  WEB_ORIGIN: z.url().default('http://localhost:5173'),
  DATABASE_URL: z.url(),
  APP_SECRET: z.string().min(32),
  COOKIE_SECURE: z.stringbool().default(true),
  /** Number of proxies in front of the API. Never "trust all": clients could then forge their address. */
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  /** Health and Prometheus metrics, on a port that is never published. Empty turns it off. */
  METRICS_PORT: z.coerce.number().int().optional(),
  APP_VERSION: z.string().default('development'),
  LOG_LEVEL: z.enum(['silent', 'error', 'warn', 'info', 'debug']).default('info'),
  AUTH_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(10),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(600),
  /** Read-only access to the marts. Without it, only the Analytics page is missing. */
  ANALYTICS_DATABASE_URL: z.url().optional(),
  /** Address of Metabase, for the link on the Analytics page. */
  METABASE_URL: z.url().optional(),
  /** `builtin` answers with fixed rules and sends nothing anywhere. `anthropic` also needs the consent of each workspace's owner. */
  ASSISTANT_PROVIDER: z.enum(['builtin', 'anthropic']).default('builtin'),
  ASSISTANT_MODEL: z.string().default('claude-opus-5-6'),
  ASSISTANT_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(20),
  REDIS_URL: z.url(),
  RABBITMQ_URL: z.url(),
  /** Prefix of every queue, exchange and Redis key, so that tests and development can share the servers. */
  QUEUE_PREFIX: z.string().regex(/^[a-z0-9-]+$/).default('devtrack'),
  SMTP_URL: z.url(),
  MAIL_FROM: z.string().default('DevTrack <devtrack@localhost>'),
});

const parsed = Config.safeParse(process.env);
if (!parsed.success) {
  // Names only: values may be secrets.
  throw new Error(`Invalid configuration: ${[...new Set(parsed.error.issues.map((i) => i.path.join('.')))].join(', ')}`);
}
export const config = parsed.data;
