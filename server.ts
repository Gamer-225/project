import http from 'http';
import fs from 'fs';
import path from 'path';
import express from 'express';
import {createExpressApp} from './src/server/app.ts';
import {loadServerConfig, type ServerConfig} from './src/server/config.ts';
import {RamRoomStore} from './src/server/roomStore.ts';
import {attachWebSocketRelay} from './src/server/wsServer.ts';

export async function createStealthServer(options?: {
  config?: ServerConfig;
  attachFrontend?: boolean;
}) {
  const config = options?.config ?? loadServerConfig();
  const attachFrontend = options?.attachFrontend ?? true;

  const roomStore = new RamRoomStore();
  const app = createExpressApp(config, roomStore);
  const server = http.createServer(app);
  const wss = attachWebSocketRelay(server, roomStore, config.corsOrigins, config.isProduction);

  if (attachFrontend) {
    if (!config.isProduction) {
      const {createServer: createViteServer} = await import('vite');
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          hmr: process.env.DISABLE_HMR !== 'true' ? {server} : false,
        },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(process.cwd(), 'dist');
      if (fs.existsSync(distDir)) {
        app.use(express.static(distDir));
        app.get('*', (_req, res) => {
          res.sendFile(path.join(distDir, 'index.html'));
        });
      }
    }
  }

  return {app, server, wss, roomStore, config};
}

// Start server when executed directly (tsx server.ts or node server.ts)
const isEntrypoint =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isEntrypoint) {
  createStealthServer()
    .then(({server, config}) => {
      server.listen(config.port, '0.0.0.0', () => {
        console.log(
          `[STEALTH] Relay server listening on http://0.0.0.0:${config.port} (${config.nodeEnv})`,
        );
      });
    })
    .catch((err) => {
      console.error('[STEALTH] Failed to start server:', err);
      process.exit(1);
    });
}
