// npm run db:backup             writes .tmp/backups/devtrack-<time>.dump
// npm run db:restore -- <file>  restores it into a new, empty database called devtrack_restored. It never touches the original.
import { spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, statSync } from 'node:fs';

const inDb = (args, stdio = 'inherit') => {
  const { status } = spawnSync('docker', ['compose', 'exec', '-T', 'db', ...args], { stdio });
  if (status !== 0) throw new Error(`${args[0]} failed`);
};
const sql = (...statements) => inDb(['psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-q', ...statements.flatMap((s) => ['-c', s])]);
const [action, file] = process.argv.slice(2);
if (action === 'backup') {
  mkdirSync('.tmp/backups', { recursive: true });
  const target = `.tmp/backups/devtrack-${new Date().toISOString().replaceAll(/[:.]/g, '-')}.dump`;
  const out = openSync(target, 'wx', 0o600);
  inDb(['pg_dump', '-U', 'postgres', '-Fc', 'devtrack'], ['ignore', out, 'inherit']);
  closeSync(out);
  console.log(`${target} (${Math.round(statSync(target).size / 1024)} KB). It contains personal data: keep it private.`);
} else if (action === 'restore' && file) {
  const input = openSync(file, 'r');
  sql('DROP DATABASE IF EXISTS devtrack_restored WITH (FORCE)', 'CREATE DATABASE devtrack_restored OWNER devtrack_owner');
  inDb(['pg_restore', '-U', 'postgres', '-d', 'devtrack_restored', '--exit-on-error'], [input, 'inherit', 'inherit']);
  closeSync(input);
  console.log('Restored into the database devtrack_restored. Check it before you switch to it: docs/operations.md');
} else {
  console.error('Use: npm run db:backup, or npm run db:restore -- <file>');
  process.exitCode = 1;
}
