import { createConnection, createServer, type Server, type Socket } from 'node:net';

/** Stands between the code and a real server, so a test can take the server away and give it back. */
export async function proxy(target: string) {
  const { hostname, port } = new URL(target);
  const sockets = new Set<Socket>();
  let server: Server;
  let own = 0;
  const up = () => new Promise<void>((resolve) => {
    server = createServer((client) => {
      const upstream = createConnection({ host: hostname, port: Number(port) });
      for (const [a, b] of [[client, upstream], [upstream, client]] as const) {
        sockets.add(a);
        a.on('error', () => undefined).on('close', () => { sockets.delete(a); b.destroy(); });
        a.pipe(b);
      }
    }).listen(own, '127.0.0.1', () => { own = (server.address() as { port: number }).port; resolve(); });
  });
  const down = () => new Promise<void>((resolve) => {
    server.close(() => resolve());
    for (const socket of sockets) socket.destroy();
  });
  await up();
  const url = new URL(target);
  url.host = `127.0.0.1:${own}`;
  return { url: url.href, up, down };
}
