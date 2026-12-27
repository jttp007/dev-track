// Builds the current files, releases them to the local cluster and reports the result to DevTrack: npm run deploy:local
// DEVTRACK_URL and DEVTRACK_TOKEN say where to report. Without them the release still happens.
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const run = (file, args, options = {}) => execFileSync(file, args, { stdio: ['pipe', 'inherit', 'inherit'], ...options });
const read = (file, args) => execFileSync(file, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }).trim();
const kubectl = (...args) => run('kubectl', ['--context', 'devtrack', '-n', 'devtrack', ...args]);
const has = (...args) => { try { read('kubectl', ['--context', 'devtrack', '-n', 'devtrack', 'get', ...args]); return true; } catch { return false; } };

if (!has('resourcequota/devtrack')) {
  console.error('The local cluster is not ready. Run "npm run platform:up" first.');
  process.exit(1);
}

/** A clean commit is released under its own hash. Uncommitted files get the hash of their content, and the report says so. */
function identify() {
  let head = null;
  try { head = read('git', ['rev-parse', '--verify', 'HEAD']); } catch { /* no commit yet */ }
  if (head && !read('git', ['status', '--porcelain'])) return { sha: head, committed: true };
  const hash = createHash('sha256');
  for (const file of read('git', ['ls-files', '-co', '--exclude-standard']).split('\n').sort()) try { hash.update(file).update(readFileSync(file)); } catch { /* deleted, or a link */ }
  return { sha: hash.digest('hex').slice(0, 40), committed: false };
}
const { sha, committed } = identify();
const version = sha.slice(0, 12);

/** The last release that worked, and the one that is there now. They differ after a first release that failed. */
let released = '';
try { released = read('kubectl', ['--context', 'devtrack', '-n', 'devtrack', 'get', 'service/api', '-o', 'jsonpath={.metadata.annotations.released-version}']); } catch { /* nothing yet */ }
let previous = null;
try { previous = read('kubectl', ['--context', 'devtrack', '-n', 'devtrack', 'get', 'deployment/api', '-o', 'jsonpath={.spec.template.spec.containers[0].image}']).split(':')[1]; } catch { /* the first release */ }
function commits() {
  if (!committed) return [];
  let range = 'HEAD';
  try { if (released) { read('git', ['cat-file', '-e', `${released}^{commit}`]); range = `${released}..HEAD`; } } catch { /* it was not made from a commit */ }
  return read('git', ['log', '-n', '200', '--format=%H%x09%cI%x09%s', range]).split('\n').filter(Boolean).map((line) => {
    const [hash, at, ...subject] = line.split('\t');
    return { sha: hash, committedAt: new Date(at).toISOString(), subject: subject.join(' ').slice(0, 500) };
  });
}

const { DEVTRACK_URL: url, DEVTRACK_TOKEN: token, DEVTRACK_ENVIRONMENT: environment = 'minikube' } = process.env;
const steps = ['Build images', 'Load images into the cluster', 'Start database and queues', 'Migrate the database', 'Replace the running version', 'Check that it answers'].map((name) => ({ name, result: 'SKIPPED', seconds: null }));
const base = { environment, source: 'local', externalId: randomUUID(), commitSha: sha, workflowName: committed ? 'Release to minikube' : 'Release of uncommitted files to minikube', startedAt: new Date().toISOString(), commits: commits() };
/** A release must not fail because its report could not be delivered. */
async function report(status) {
  if (!url || !token) return console.log(`Not reported: set DEVTRACK_URL and DEVTRACK_TOKEN. Result: ${status}`);
  try {
    const answer = await fetch(`${url}/api/v1/ingest/deployments`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ ...base, status, finishedAt: status === 'RUNNING' ? null : new Date().toISOString(), steps }),
    });
    console.log(answer.ok ? `Reported to DevTrack: ${status}` : `DevTrack refused the report: ${answer.status} ${await answer.text()}`);
  } catch (error) { console.log(`DevTrack could not be reached for the report: ${error.message}`); }
}
async function step(index, action) {
  console.log(`\n== ${steps[index].name}`);
  const started = performance.now();
  try {
    await action();
    steps[index].result = 'SUCCEEDED';
  } catch (error) {
    steps[index].result = 'FAILED';
    throw error;
  } finally { steps[index].seconds = Math.round((performance.now() - started) / 100) / 10; }
}
const apply = (folder) => kubectlInput(read('kubectl', ['kustomize', `infra/k8s/local/${folder}`]).replaceAll('VERSION', version));
const kubectlInput = (input) => run('kubectl', ['--context', 'devtrack', 'apply', '-f', '-'], { input, stdio: ['pipe', 'inherit', 'inherit'] });

/** Random passwords, created once and kept only in the cluster. */
function createSecrets() {
  if (has('secret/devtrack')) return;
  const random = () => randomBytes(24).toString('hex');
  const [admin, owner, app, rabbit] = [random(), random(), random(), random()];
  const secret = (name, stringData) => ({ apiVersion: 'v1', kind: 'Secret', metadata: { name, namespace: 'devtrack' }, stringData });
  kubectlInput(JSON.stringify({ apiVersion: 'v1', kind: 'List', items: [
    secret('devtrack-data', { POSTGRES_PASSWORD: admin, OWNER_PASSWORD: owner, APP_PASSWORD: app, RABBITMQ_PASSWORD: rabbit }),
    secret('devtrack-migrate', { MIGRATION_DATABASE_URL: `postgresql://devtrack_owner:${owner}@db:5432/devtrack` }),
    secret('devtrack', { DATABASE_URL: `postgresql://devtrack_app:${app}@db:5432/devtrack`, RABBITMQ_URL: `amqp://devtrack:${rabbit}@rabbitmq:5672`, APP_SECRET: random() }),
  ] }));
}

const images = ['api', 'migrate', 'web'].map((name) => `devtrack/${name}:${version}`);
// Not part of a release: its version changes only together with infra/docker/postgres.Dockerfile.
const database = read('kubectl', ['kustomize', 'infra/k8s/local/data']).match(/devtrack\/postgres:\S+/)[0];
await report('RUNNING');
try {
  await step(0, () => { for (const [i, name] of ['api', 'migrate', 'web'].entries()) run('docker', ['build', '-q', '-f', 'infra/docker/Dockerfile', '--target', name, '--build-arg', `VERSION=${version}`, '-t', images[i], '.']); run('docker', ['build', '-q', '-f', 'infra/docker/postgres.Dockerfile', '-t', database, 'infra/docker']); });
  await step(1, () => run('minikube', ['-p', 'devtrack', 'image', 'load', ...images, database]));
  await step(2, () => {
    createSecrets();
    apply('data');
    for (const name of ['db', 'redis', 'rabbitmq']) kubectl('rollout', 'status', `statefulset/${name}`, '--timeout=300s');
  });
  await step(3, () => {
    apply('migrate');
    kubectl('wait', '--for=condition=complete', `job/migrate-${version}`, '--timeout=180s');
  });
  await step(4, () => {
    apply('app');
    try {
      for (const name of ['api', 'worker', 'web']) kubectl('rollout', 'status', `deployment/${name}`, '--timeout=120s');
    } catch (error) {
      // The old copies still answer. Going back removes the broken ones and leaves the cluster as it was.
      if (previous) for (const name of ['api', 'worker', 'web']) kubectl('rollout', 'undo', `deployment/${name}`);
      throw error;
    }
  });
  await step(5, async () => {
    const forward = spawn('kubectl', ['--context', 'devtrack', '-n', 'devtrack', 'port-forward', 'svc/web', '8092:80'], { stdio: 'ignore' });
    try {
      for (let attempt = 1; ; attempt++) {
        const ok = await Promise.all(['/', '/openapi.json'].map((path) => fetch(`http://127.0.0.1:8092${path}`).then((r) => r.ok, () => false)));
        if (ok.every(Boolean)) break;
        if (attempt === 20) throw new Error('The new version does not answer through its web server');
        await new Promise((r) => setTimeout(r, 1000));
      }
    } finally { forward.kill(); }
  });
  kubectl('annotate', 'service/api', `released-version=${version}`, '--overwrite');
  await report('SUCCEEDED');
  console.log(`\nVersion ${version} is running. Open it with "npm run cluster:open", then http://localhost:8091`);
} catch (error) {
  await report('FAILED');
  console.error(`\nThe release failed: ${error.message}\nThe previous version, if there was one, keeps running.`);
  process.exitCode = 1;
}
