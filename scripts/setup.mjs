// One command from a clean clone to a running application: npm run setup, then npm run dev.
import { execSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, readFileSync } from 'node:fs';

const run = (command) => {
  console.log(`\n> ${command}`);
  execSync(command, { stdio: 'inherit' });
};
try {
  execSync('docker info', { stdio: 'ignore' });
} catch {
  console.error('Docker is not running. Start Docker Desktop, then run this again.');
  process.exit(1);
}
if (!existsSync('apps/api/.env')) copyFileSync('apps/api/.env.example', 'apps/api/.env');
// After an update, an older .env gets the settings it does not have yet. Existing values stay.
const current = readFileSync('apps/api/.env', 'utf8');
const missing = readFileSync('apps/api/.env.example', 'utf8').split('\n').filter((line) => /^[A-Z_]+=/.test(line) && !new RegExp(`^${line.split('=')[0]}=`, 'm').test(current));
if (missing.length) appendFileSync('apps/api/.env', `\n${missing.join('\n')}\n`);
run('npm install');
run('npm run services:up');
run('npm run db:migrate');
run('npm run db:seed');
console.log('\nReady. Run "npm run dev", open http://localhost:5173 and sign in with the demonstration account from README.md.');
