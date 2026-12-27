// Creates the local cluster and its platform pieces: npm run platform:up. Running it again changes nothing.
// Terraform runs from its image, so nothing has to be installed.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const action = process.argv[2] ?? 'apply';
const run = (file, args, options = {}) => execFileSync(file, args, { stdio: 'inherit', ...options });
const read = (file, args) => execFileSync(file, args, { encoding: 'utf8' }).trim();

let running = false;
try { running = read('minikube', ['status', '-p', 'devtrack', '--format', '{{.APIServer}}']) === 'Running'; } catch { /* it does not exist or is stopped */ }
// Calico enforces the network policies. Without it Kubernetes accepts them and ignores them.
if (!running) run('minikube', ['start', '-p', 'devtrack', '--driver=docker', '--cni=calico', '--cpus=4', '--memory=3500', '--keep-context=true', '--addons=ingress']);

// Terraform's container reaches the cluster on their shared Docker network, not through the port on this computer.
const address = read('docker', ['inspect', 'devtrack', '--format', '{{(index .NetworkSettings.Networks "devtrack").IPAddress}}']);
const kubeconfig = read('kubectl', ['config', 'view', '--context', 'devtrack', '--minify', '--flatten']).replace(/server: .*/, `server: https://${address}:8443`);
mkdirSync('.tmp', { recursive: true });
writeFileSync('.tmp/kubeconfig', kubeconfig, { mode: 0o600 });

const terraform = (...args) => run('docker', ['run', '--rm', '--network', 'devtrack', '-v', `${resolve('.')}:/repo`, '-w', '/repo/infra/terraform/local', '-e', 'TF_VAR_kubeconfig=/repo/.tmp/kubeconfig', 'hashicorp/terraform:1.17.3', ...args]);
terraform('init', '-input=false');
terraform(action, '-input=false', ...(action === 'plan' ? [] : ['-auto-approve']));
