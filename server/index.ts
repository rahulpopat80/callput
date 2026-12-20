import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { SignalEventPacket } from '../shared/types.ts';
import { verifySessionToken } from './auth.ts';
import { purgeExpiredContractOver } from './storage.ts';
import {
  app,
  engine,
  ensureMarketInitialized,
  getCurrentSettings,
  runTickCycle,
  setBroadcastFn,
  setTickLoopRestarter,
  store,
} from './app.ts';

const PORT = Number(process.env.PORT || 3000);

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function broadcastJson(payload: unknown): void {
  const msg = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
  }
}

setBroadcastFn(broadcastJson);

wss.on('connection', (ws, req) => {
  try {
    const reqUrl = new URL(req.url || '/', `http://localhost:${PORT}`);
    const token = reqUrl.searchParams.get('token');
    if (!verifySessionToken(token)) {
      ws.close(1008, 'Unauthorized');
      return;
    }
  } catch {
    ws.close(1008, 'Unauthorized');
    return;
  }
  const snapshot = engine.getDashboardSnapshot();
  ws.send(JSON.stringify({ type: 'SNAPSHOT', snapshot } satisfies SignalEventPacket));
});

let tickTimer: NodeJS.Timeout | null = null;

function restartTickLoop(): void {
  if (tickTimer) clearInterval(tickTimer);
  const currentSettings = getCurrentSettings();
  const interval = Math.min(250, Math.max(200, currentSettings.execution.tickIntervalMs || 200));
  tickTimer = setInterval(() => runTickCycle(true), interval);
}

setTickLoopRestarter(restartTickLoop);

async function boot(): Promise<void> {
  await ensureMarketInitialized(true);
  restartTickLoop();

  // Hourly cleanup for 10-day CONTRACT OVER expiration
  setInterval(() => {
    const changed = purgeExpiredContractOver(
      store,
      getCurrentSettings().execution.contractOverRetentionDays
    );
    if (changed) {
      broadcastJson({
        type: 'SNAPSHOT',
        snapshot: engine.getDashboardSnapshot(),
      } satisfies SignalEventPacket);
    }
  }, 60 * 60 * 1000);

  const distDir = path.resolve(process.cwd(), 'dist');
  const useStaticDist = process.env.NODE_ENV === 'production';

  if (useStaticDist && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(
      `[Rahul's Call-Put Module] Server listening on http://0.0.0.0:${PORT} (Tick rate: ${getCurrentSettings().execution.tickIntervalMs}ms)`
    );
  });
}

void boot();
