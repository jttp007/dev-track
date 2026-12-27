// The analytics part: node scripts/data.mjs setup | up | run [--full | --since TIME] | reset | test
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const [command, ...rest] = process.argv.slice(2);
const docker = (args, options = {}) => execFileSync('docker', ['compose', ...args], { stdio: 'inherit', ...options });
/** Runs a file, or text, as the administrator of the local database server. */
const psql = (database, input, variables = {}) =>
  docker(['exec', '-T', 'db', 'psql', '-qAtX', '-v', 'ON_ERROR_STOP=1', ...Object.entries(variables).flatMap(([k, v]) => ['-v', `${k}=${v}`]), '-U', 'postgres', '-d', database],
    { input: input.endsWith('.sql') && existsSync(input) ? readFileSync(input) : input, stdio: ['pipe', 'pipe', 'inherit'] }).toString().trim();

function setup(source = 'devtrack', warehouse = 'devtrack_analytics') {
  psql('postgres', 'data/setup/databases.sql', { warehouse });
  psql(source, 'data/setup/source-access.sql');
  psql(warehouse, `SET ROLE devtrack_etl; ${readFileSync('data/setup/warehouse.sql', 'utf8')}`);
  psql(warehouse, 'data/setup/warehouse-access.sql', { warehouse });
}

if (command === 'setup') setup();
else if (command === 'up') {
  setup();
  docker(['--profile', 'data', 'up', '-d', '--build', '--wait']);
  execFileSync(process.execPath, ['scripts/metabase.mjs'], { stdio: 'inherit' });
  console.log('Airflow: http://localhost:8088   Metabase: http://localhost:3030');
} else if (command === 'run') docker(['run', '--rm', '--build', 'etl', 'run', ...rest]);
else if (command === 'reset') {
  // The seed writes records of the past. A pipeline that remembers a later time would never read them.
  if (psql('postgres', "SELECT 1 FROM pg_database WHERE datname = 'devtrack_analytics'")) {
    psql('devtrack_analytics', 'DROP SCHEMA IF EXISTS raw, staging, marts, etl CASCADE');
    setup();
    console.log('Analytics database emptied. Fill it with: npm run data:run');
  }
} else if (command === 'test') {
  const [source, warehouse] = ['devtrack_data_test', 'devtrack_data_test_analytics'];
  for (const name of [source, warehouse]) psql('postgres', `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  psql('postgres', `CREATE DATABASE ${source} OWNER devtrack_owner`);
  psql(source, 'ALTER DEFAULT PRIVILEGES FOR ROLE devtrack_owner GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO devtrack_app; ALTER DEFAULT PRIVILEGES FOR ROLE devtrack_owner GRANT USAGE, SELECT ON SEQUENCES TO devtrack_app');
  const url = (user) => `postgresql://${user}:${user}_dev@127.0.0.1:5434/${source}`;
  const env = { ...process.env, DATABASE_URL: url('devtrack_app'), MIGRATION_DATABASE_URL: url('devtrack_owner') };
  execFileSync('npm', ['run', 'db:migrate'], { env, stdio: 'inherit', shell: true });
  execFileSync('npm', ['run', 'db:seed'], { env, stdio: 'inherit', shell: true });
  setup(source, warehouse);
  const inside = (user, database) => `postgresql://${user}:${user}_dev@db:5432/${database}`;
  docker(['run', '--rm', '--build', '--entrypoint', 'python', '-e', `SOURCE_DATABASE_URL=${inside('devtrack_extract', source)}`, '-e', `WAREHOUSE_DATABASE_URL=${inside('devtrack_etl', warehouse)}`,
    '-e', `WRITER_DATABASE_URL=${inside('devtrack_owner', source)}`, '-e', `READER_DATABASE_URL=${inside('devtrack_marts', warehouse)}`, 'etl', '-m', 'unittest', '-v', 'tests.test_pipeline']);
} else {
  console.error('Use one of: setup, up, run [--full | --since TIME], reset, test');
  process.exit(1);
}
