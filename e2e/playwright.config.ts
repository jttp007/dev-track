import { defineConfig } from '@playwright/test';

const host = process.env.TEST_DB_HOST ?? '127.0.0.1:5434';
const api = 'http://127.0.0.1:4100';
const web = 'http://localhost:5273';

/** Runs the production build of the web application against its own database, so development data is not touched. */
export default defineConfig({
  testDir: '.',
  fullyParallel: true,
  workers: 4,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  outputDir: '../test-results',
  use: {
    baseURL: web, trace: 'retain-on-failure', screenshot: 'only-on-failure', viewport: { width: 1280, height: 860 }, reducedMotion: 'reduce',
    // CI installs Chromium. A Windows developer already has Edge, so nothing needs to be downloaded.
    channel: process.env.CI ? undefined : (process.env.PLAYWRIGHT_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome')),
  },
  webServer: [
    {
      command: 'npm run serve:e2e -w @devtrack/api', cwd: '..', url: `${api}/health/ready`, timeout: 90_000, stdout: 'ignore',
      env: {
        API_PORT: '4100', WEB_ORIGIN: web, COOKIE_SECURE: 'false', LOG_LEVEL: 'error', AUTH_RATE_LIMIT_PER_MINUTE: '10000', APP_SECRET: 'e2e-secret-e2e-secret-e2e-secret-e2e',
        REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:6379/2', RABBITMQ_URL: process.env.TEST_RABBITMQ_URL ?? 'amqp://devtrack:devtrack_dev@127.0.0.1:5672', SMTP_URL: process.env.TEST_SMTP_URL ?? 'smtp://127.0.0.1:1025', QUEUE_PREFIX: 'devtrack-e2e', RATE_LIMIT_PER_MINUTE: '100000',
        ANALYTICS_DATABASE_URL: `postgresql://devtrack_owner:devtrack_owner_dev@${host}/devtrack_e2e_analytics`,
        DATABASE_URL: `postgresql://devtrack_app:devtrack_app_dev@${host}/devtrack_e2e`, MIGRATION_DATABASE_URL: `postgresql://devtrack_owner:devtrack_owner_dev@${host}/devtrack_e2e`,
      },
    },
    { command: 'npx vite build && npx vite preview --port 5273', cwd: '../apps/web', url: web, timeout: 90_000, env: { API_URL: api } },
  ],
});
