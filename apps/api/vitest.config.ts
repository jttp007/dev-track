import { defineConfig } from 'vitest/config';

const host = process.env.TEST_DB_HOST ?? '127.0.0.1:5434';
export const testEnv = {
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  APP_SECRET: 'test-secret-test-secret-test-secret-1',
  COOKIE_SECURE: 'false',
  AUTH_RATE_LIMIT_PER_MINUTE: '100000',
  RATE_LIMIT_PER_MINUTE: '100000',
  ASSISTANT_RATE_LIMIT_PER_MINUTE: '100000',
  // Whatever the computer has configured: tests never talk to an outside provider.
  ASSISTANT_PROVIDER: 'builtin',
  // Database 1 and the prefix keep tests away from development data on the same servers.
  REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:6379/1',
  RABBITMQ_URL: process.env.TEST_RABBITMQ_URL ?? 'amqp://devtrack:devtrack_dev@127.0.0.1:5672',
  SMTP_URL: process.env.TEST_SMTP_URL ?? 'smtp://127.0.0.1:1025',
  QUEUE_PREFIX: 'devtrack-test',
  DATABASE_URL: `postgresql://devtrack_app:devtrack_app_dev@${host}/devtrack_test`,
  ANALYTICS_DATABASE_URL: `postgresql://devtrack_owner:devtrack_owner_dev@${host}/devtrack_test_analytics`,
  MIGRATION_DATABASE_URL: `postgresql://devtrack_owner:devtrack_owner_dev@${host}/devtrack_test`,
};

export default defineConfig({
  test: { include: ['test/**/*.test.ts', 'src/**/*.test.ts'], globalSetup: 'test/global-setup.ts', env: testEnv, testTimeout: 20_000, hookTimeout: 30_000, maxWorkers: 4 },
});
