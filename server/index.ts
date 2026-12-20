import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import cors from 'cors';
import { WebSocketServer, WebSocket } from 'ws';
import {
  ModuleSettings,
  OptionSide,
  SignalEventPacket,
  TickUpdatePacket,
} from '../shared/types.ts';
import { DEFAULT_SETTINGS } from './defaults.ts';
import {
  changePassword,
  initAuth,
  logoutSession,
  verifyLogin,
  verifySessionToken,
} from './auth.ts';
import {
  loadSettings,
  loadStore,
  purgeExpiredContractOver,
  purgeOldMassages,
  saveSettings,
} from './storage.ts';
import { getIstParts, analyzeScriptIndicators } from './indicators.ts';
import { MarketDataManager } from './marketData.ts';
import { SignalEngine } from './signalEngine.ts';

const PORT = Number(process.env.PORT || 3000);

initAuth();
let currentSettings: ModuleSettings = loadSettings();
const store = loadStore();

function extractBearerToken(req: express.Request): string | null {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    const t = auth.slice(7).trim();
    if (t) return t;
  }
  if (typeof req.query.token === 'string' && req.query.token.trim()) {
    return req.query.token.trim();
  }
  return null;
}

const requireAuth: express.RequestHandler = (req, res, next) => {
  const token = extractBearerToken(req);
  const loginId = verifySessionToken(token);
  if (!loginId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  next();
};

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));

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

const market = new MarketDataManager(() => currentSettings);
const engine = new SignalEngine(
  market,
  store,
  () => currentSettings,
  (pkt: SignalEventPacket) => {
    broadcastJson(pkt);
  }
);

// REST Endpoints — Auth (Public)
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: Date.now() });
});

app.post('/api/auth/login', (req, res) => {
  const loginId = typeof req.body?.loginId === 'string' ? req.body.loginId : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const result = verifyLogin(loginId, password);
  if (!result) {
    res.status(401).json({ error: 'Invalid Login ID or Password' });
    return;
  }
  res.json({ ok: true, token: result.token, loginId: result.loginId });
});

app.get('/api/auth/me', (req, res) => {
  const loginId = verifySessionToken(extractBearerToken(req));
  if (!loginId) {
    res.status(401).json({ ok: false, error: 'Unauthorized' });
    return;
  }
  res.json({ ok: true, loginId });
});

app.post('/api/auth/change-password', (req, res) => {
  const loginId = typeof req.body?.loginId === 'string' ? req.body.loginId : '';
  const currentPassword =
    typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  const result = changePassword(loginId, currentPassword, newPassword);
  if (!result.ok) {
    res.status(400).json({ ok: false, error: result.error });
    return;
  }
  res.json({ ok: true, message: 'Password updated successfully' });
});

app.post('/api/auth/logout', (req, res) => {
  logoutSession(extractBearerToken(req));
  res.json({ ok: true });
});

// Protected Data APIs
app.get('/api/snapshot', requireAuth, (_req, res) => {
  res.json(engine.getDashboardSnapshot());
});

app.get('/api/search', requireAuth, async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : '';
  const items = await market.searchUniversal(q);
  res.json({ query: q, items });
});

app.get('/api/chart-universal', requireAuth, async (req, res) => {
  const symbol = typeof req.query.symbol === 'string' ? req.query.symbol.trim() : '';
  if (!symbol) {
    res.status(400).json({ error: 'symbol is required' });
    return;
  }
  const builtInId = typeof req.query.builtInScriptId === 'string' ? req.query.builtInScriptId : '';
  if (builtInId) {
    const series = engine.getChartSeriesForScript(builtInId);
    const st = market.getState(builtInId);
    if (series && st) {
      const change = Math.round((st.price - st.prevClose) * 100) / 100;
      const changePct = st.prevClose > 0 ? Math.round((change / st.prevClose) * 10000) / 100 : 0;
      res.json({
        meta: {
          title: st.script.displayName,
          symbol: st.script.id,
          exchange: st.script.segment === 'MCX' ? 'MCX' : st.script.id === 'SENSEX' ? 'BSE' : 'NSE',
          price: st.price,
          prevClose: st.prevClose,
          change,
          changePct,
          dayHigh: st.dayHigh,
          dayLow: st.dayLow,
          isMarketOpen: market.isMarketOpen(st.script),
          currency: st.script.currency ?? 'INR',
        },
        series,
      });
      return;
    }
  }

  const yahooSymbol = typeof req.query.yahooSymbol === 'string' ? req.query.yahooSymbol : undefined;
  const entityType = typeof req.query.entityType === 'string' ? req.query.entityType : 'STOCK';
  const exchange = typeof req.query.exchange === 'string' ? req.query.exchange : 'NSE';
  const expDate = typeof req.query.expDate === 'string' ? req.query.expDate : undefined;
  const strikePrice = req.query.strikePrice ? Number(req.query.strikePrice) : undefined;
  const optionSide = req.query.optionSide === 'PE' ? 'PE' : req.query.optionSide === 'CE' ? 'CE' : undefined;
  const ltp = req.query.ltp ? Number(req.query.ltp) : undefined;
  const title = typeof req.query.title === 'string' && req.query.title ? req.query.title : symbol;

  const data = await market.fetchUniversalChartInput({
    symbol,
    yahooSymbol,
    entityType,
    exchange,
    expDate,
    strikePrice: Number.isFinite(strikePrice) ? strikePrice : undefined,
    optionSide,
    ltp: Number.isFinite(ltp) ? ltp : undefined,
  });
  if (!data) {
    res.status(404).json({ error: `No chart data found for ${symbol}` });
    return;
  }

  const { series } = analyzeScriptIndicators(data.script, data.bars, data.bars, currentSettings);
  res.json({
    meta: {
      title,
      symbol,
      exchange,
      expDate,
      price: data.price,
      prevClose: data.prevClose,
      change: data.change,
      changePct: data.changePct,
      dayHigh: data.dayHigh,
      dayLow: data.dayLow,
      isMarketOpen: data.isMarketOpen,
      currency: data.currency,
    },
    series,
  });
});

app.get('/api/chart/:scriptId', requireAuth, (req, res) => {
  const scriptId = Array.isArray(req.params.scriptId) ? req.params.scriptId[0] : req.params.scriptId;
  const strikeParam = req.query.strike ? Number(req.query.strike) : undefined;
  const sideParam = (req.query.side === 'PE' ? 'PE' : 'CE') as OptionSide;
  const series = engine.getChartSeriesForScript(scriptId, strikeParam, sideParam);
  if (!series) {
    res.status(404).json({ error: `Script ${scriptId} not found` });
    return;
  }
  res.json(series);
});

app.get('/api/settings', requireAuth, (_req, res) => {
  res.json(currentSettings);
});

app.put('/api/settings', requireAuth, (req, res) => {
  const incoming = req.body as ModuleSettings;
  if (!incoming || !incoming.indices || !incoming.mcx || !incoming.stocks) {
    res.status(400).json({ error: 'Invalid settings payload' });
    return;
  }
  currentSettings = {
    indices: { ...DEFAULT_SETTINGS.indices, ...incoming.indices },
    mcx: { ...DEFAULT_SETTINGS.mcx, ...incoming.mcx },
    stocks: { ...DEFAULT_SETTINGS.stocks, ...incoming.stocks },
    aiDigital: { ...DEFAULT_SETTINGS.aiDigital, ...incoming.aiDigital },
    execution: {
      ...DEFAULT_SETTINGS.execution,
      ...incoming.execution,
      tickIntervalMs: Math.min(250, Math.max(200, incoming.execution?.tickIntervalMs ?? 200)),
    },
    scripts:
      Array.isArray(incoming.scripts) && incoming.scripts.length > 0
        ? incoming.scripts
        : currentSettings.scripts,
  };
  saveSettings(currentSettings);
  restartTickLoop();
  const snapshot = engine.getDashboardSnapshot();
  broadcastJson({ type: 'SNAPSHOT', snapshot } satisfies SignalEventPacket);
  res.json(snapshot);
});

app.post('/api/settings/reset', requireAuth, (_req, res) => {
  currentSettings = structuredClone(DEFAULT_SETTINGS);
  saveSettings(currentSettings);
  restartTickLoop();
  const snapshot = engine.getDashboardSnapshot();
  broadcastJson({ type: 'SNAPSHOT', snapshot } satisfies SignalEventPacket);
  res.json(snapshot);
});

app.post('/api/signals/:id/pin', requireAuth, (req, res) => {
  const sigId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const updated = engine.togglePin(sigId);
  if (!updated) {
    res.status(404).json({ error: 'Signal not found' });
    return;
  }
  const snapshot = engine.getDashboardSnapshot();
  broadcastJson({ type: 'SNAPSHOT', snapshot } satisfies SignalEventPacket);
  res.json(updated);
});

app.post('/api/signals/:id/close', requireAuth, (req, res) => {
  const sigId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const outcome = req.body?.outcome === 'TGT1' ? 'TGT1' : 'EXIT';
  const closed = engine.manualCloseSignal(sigId, outcome);
  if (!closed) {
    res.status(404).json({ error: 'Signal not found' });
    return;
  }
  const snapshot = engine.getDashboardSnapshot();
  broadcastJson({ type: 'SNAPSHOT', snapshot } satisfies SignalEventPacket);
  res.json(closed);
});

app.post('/api/scan', requireAuth, (_req, res) => {
  const created = [];
  for (const script of currentSettings.scripts) {
    if (!script.enabled || script.isReferenceOnly || script.segment === 'COMEX') continue;
    const sig = engine.evaluateScriptForNewSignal(script.id, Date.now(), true);
    if (sig) created.push(sig);
  }
  const snapshot = engine.getDashboardSnapshot();
  broadcastJson({ type: 'SNAPSHOT', snapshot } satisfies SignalEventPacket);
  res.json({ createdCount: created.length, created, snapshot });
});

app.post('/api/feed-mode', requireAuth, (req, res) => {
  const mode = req.body?.feedMode === 'ACTIVE_SIMULATOR' ? 'ACTIVE_SIMULATOR' : 'LIVE_HYBRID';
  currentSettings = {
    ...currentSettings,
    execution: {
      ...currentSettings.execution,
      feedMode: mode,
    },
  };
  saveSettings(currentSettings);
  const snapshot = engine.getDashboardSnapshot();
  broadcastJson({ type: 'SNAPSHOT', snapshot } satisfies SignalEventPacket);
  res.json(snapshot);
});

// Production static serving / dev Vite middleware is mounted in boot() after API routes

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
let scanCounter = 0;
let lastIstDateKey = getIstParts(Date.now()).dateKey;

function runTickCycle(): void {
  const nowMs = Date.now();
  const curIstKey = getIstParts(nowMs).dateKey;
  if (curIstKey !== lastIstDateKey) {
    lastIstDateKey = curIstKey;
    // 12:00 AM Midnight IST reached -> automatically delete previous day's Massages!
    if (purgeOldMassages(store, nowMs)) {
      broadcastJson({
        type: 'SNAPSHOT',
        snapshot: engine.getDashboardSnapshot(nowMs),
      } satisfies SignalEventPacket);
    }
  }

  const { newBarScripts } = market.tickAll(nowMs);
  engine.tickOpenSignals(nowMs);

  // Evaluate indicator rules on newly closed 5m bars AND periodically every ~4.5s
  scanCounter += 1;
  const scriptsToScan = new Set<string>(newBarScripts);
  if (scanCounter % 20 === 0) {
    for (const s of currentSettings.scripts) {
      if (s.enabled) scriptsToScan.add(s.id);
    }
  }
  for (const id of scriptsToScan) {
    engine.evaluateScriptForNewSignal(id, nowMs);
  }

  const pkt: TickUpdatePacket = {
    type: 'TICK_BATCH',
    serverTimeMs: nowMs,
    tickers: engine.getTickerQuotes(nowMs),
    signalUpdates: engine.getSortedOpenSignals().map((s) => ({
      id: s.id,
      liveRate: s.liveRate,
      pnl: s.pnl,
      underlyingLivePrice: s.underlyingLivePrice,
      suggestion: s.suggestion,
      trailingSl: s.trailingSl,
      t1Hit: s.t1Hit,
      chancePct: s.chancePct,
    })),
    accuracy: engine.getAccuracy(),
    accuracyInd1: engine.getAccuracyByType("Rahul's Ind 1"),
    accuracyInd2: engine.getAccuracyByType("Rahul's Ind 2"),
    mcxStatus: engine.computeMcxStatus(nowMs),
    breadth: engine.computeBreadth(),
    optionDepth: market.getAllOptionDepth5(nowMs),
  };

  broadcastJson(pkt);
}

function restartTickLoop(): void {
  if (tickTimer) clearInterval(tickTimer);
  const interval = Math.min(250, Math.max(200, currentSettings.execution.tickIntervalMs || 200));
  tickTimer = setInterval(runTickCycle, interval);
}

async function boot(): Promise<void> {
  purgeExpiredContractOver(
    store,
    currentSettings.execution.contractOverRetentionDays
  );
  purgeOldMassages(store);
  await market.init();
  engine.bootstrapFromRealSessionIfEmpty();
  restartTickLoop();

  // Hourly cleanup for 10-day CONTRACT OVER expiration
  setInterval(() => {
    const changed = purgeExpiredContractOver(
      store,
      currentSettings.execution.contractOverRetentionDays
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
      `[Rahul's Call-Put Module] Server listening on http://0.0.0.0:${PORT} (Tick rate: ${currentSettings.execution.tickIntervalMs}ms)`
    );
  });
}

void boot();
