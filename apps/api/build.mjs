import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

// Our own TypeScript (including @devtrack/shared) goes into the bundle; npm packages stay in node_modules.
await build({
  entryPoints: process.argv.length > 2 ? process.argv.slice(2) : ['src/server.ts', 'src/worker.ts', 'src/ops.ts', 'src/seed/index.ts'],
  outdir: 'dist',
  outbase: 'src',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  packages: 'external',
  alias: { '@devtrack/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)) },
  sourcemap: true,
  logLevel: 'info',
});
