import { execSync } from 'node:child_process';
import pg from 'pg';
import { resetWarehouse } from '../scripts/marts.ts';
import { testEnv } from '../vitest.config.ts';

/** Rebuilds devtrack_test from the migrations, so every run also proves that they work on an empty database. */
export default async function setup() {
  const client = new pg.Client({ connectionString: testEnv.MIGRATION_DATABASE_URL });
  await client.connect();
  await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public; GRANT USAGE ON SCHEMA public TO devtrack_app;');
  await client.end();
  execSync('npx prisma migrate deploy', { env: { ...process.env, ...testEnv }, stdio: 'pipe' });
  await resetWarehouse(testEnv.MIGRATION_DATABASE_URL, testEnv.ANALYTICS_DATABASE_URL);
}
