import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { RequestHandler } from 'express';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { openDatabases } from './db/index.js';

export async function startPacsServer(options: { dev?: boolean } = {}): Promise<{
  close(): Promise<void>;
}> {
  const config = loadConfig();
  const manager = openDatabases(config);
  let viteServer: { middlewares: RequestHandler; close(): Promise<void> } | undefined;
  if (options.dev) {
    const vite = await import('vite');
    viteServer = (await vite.createServer({
      server: { middlewareMode: true, host: config.host },
      appType: 'spa',
    })) as typeof viteServer;
  }
  const app = createApp({ manager, viteMiddleware: viteServer?.middlewares, serveStatic: !options.dev });
  const server = app.listen(config.port, config.host, () => {
    console.log(`PACS is available at http://${config.host}:${config.port}`);
  });
  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await viteServer?.close();
    manager.close();
  };
  const shutdown = (): void => {
    void close().then(() => process.exit(0)).catch((error) => {
      console.error(error);
      process.exit(1);
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  return { close };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await startPacsServer({ dev: process.argv.includes('--dev') });
}
