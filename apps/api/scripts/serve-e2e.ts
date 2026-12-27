/** API and worker in one process, for the browser tests. */
await import('../src/server.ts');
await import('../src/worker.ts');
