import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { MpDatabase } from './server/mpDatabase';
import { attachMultiplayerServer } from './server/mpRouter';

async function startServer(): Promise<void> {
  const port = Number(process.env.PORT || 3000);
  const app = express();
  const httpServer = http.createServer(app);

  const mpDb = new MpDatabase(process.env.MP_DB_PATH);
  attachMultiplayerServer(httpServer, app, mpDb);

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true' ? { server: httpServer } : false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`[WIZARDING LEGACY] Full-Stack Multiplayer Server running on http://0.0.0.0:${port}`);
  });
}

void startServer();
