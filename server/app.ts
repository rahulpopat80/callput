import express from 'express';
import cors from 'cors';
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

export const IS_SERVERLESS = Boolean(process.env.VERCEL);

initAuth();
let currentSettings: ModuleSettings = loadSettings();
export const store = loadStore();

let broadcastFn: (payload: unknown) => void = () => {};
let tickLoopRestarter: () => void = () => {};

export function setBroadcastFn(fn: (payload: unknown) => void): void {
  broadcastFn = fn;
}

export function setTickLoopRestarter(fn: () => void): void {
  tickLoopRestarter = fn;
}

export function getCurrentSettings(): ModuleSettings {
  return currentSettings;
}

export const market = new MarketDataManager(() => currentSettings);
export const engine = new SignalEngine(
  market,
  store,
  () => currentSettings,
  (pkt: SignalEventPacket) => {
    broadcastFn(pkt);
  }
);

let initPromise: Promise<void> | null = null;
let initialized = false;
let scanCounter = 0;
let lastIstDateKey = getIstParts(Date.now()).dateKey;

/**
 * Lazily initializes market feeds and session signals.
 * - On persistent Node servers, pass startBackgroundTimers = true once at boot.
 * - On Vercel serverless, runs automatically with startBackgroundTimers = false on first data route request.
 */
export async function ensureMarketInitialized(
  startBackgroundTimers = !IS_SERVERLESS
): Promise<void> {
  if (initialized) return;
  if (!initPromise) {
    initPromise = (async () => {
      purgeExpiredContractOver(
        store,
        currentSettings.execution.contractOverRetentionDays
      );
      purgeOldMassages(store);
      await market.init(startBackgroundTimers);
      engine.bootstrapFromRealSessionIfEmpty();
      initialized = true;
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  await initPromise;
}

export function runTickCycle(emitBroadcast = true): TickUpdatePacket {
  const nowMs = Date.now();
  const curIstKey = getIstParts(nowMs).dateKey;
  if (curIstKey !== lastIstDateKey) {
    lastIstDateKey = curIstKey;
    if (purgeOldMassages(store, nowMs) && emitBroadcast) {
      broadcastFn({
        type: 'SNAPSHOT',
        snapshot: engine.getDashboardSnapshot(nowMs),
      } satisfies SignalEventPacket);
    }
  }

  const { newBarScripts } = market.tickAll(nowMs);
  engine.tickOpenSignals(nowMs);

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

  if (emitBroadcast) {
    broadcastFn(pkt);
  }
  return pkt;
}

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

const ensureMarketMiddleware: express.RequestHandler = (_req, res, next) => {
  void ensureMarketInitialized(!IS_SERVERLESS)
    .then(() => next())
    .catch((err) => {
      console.error('[Market Init Error]', err);
      res.status(503).json({ error: 'Market feed initialization failed. Please retry.' });
    });
};

export const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));

// REST Endpoints — Auth & Health (Public, instant — no market feed wait)
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    mode: IS_SERVERLESS ? 'serverless' : 'realtime',
    time: Date.now(),
  });
});

app.post('/api/auth/login', (req, res) => {
  const loginId = typeof req.body?.loginId === 'string' ? req.body.loginId : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const result = verifyLogin(loginId, password);
  if (!result.ok) {
    res.status(result.status).json({ ok: false, error: result.error });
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

// Protected Data APIs (lazily initialize market engine if needed)
app.get('/api/snapshot', requireAuth, ensureMarketMiddleware, (_req, res) => {
  res.json(engine.getDashboardSnapshot());
});

// On-demand tick endpoint for Vercel serverless polling fallback (when WebSockets are unavailable)
app.get('/api/tick', requireAuth, ensureMarketMiddleware, async (_req, res, next) => {
  try {
    if (IS_SERVERLESS) {
      await market.refreshLiveOnDemand();
    }
    const pkt = runTickCycle(false);
    res.json(pkt);
  } catch (err) {
    next(err);
  }
});

app.get('/api/search', requireAuth, ensureMarketMiddleware, async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const items = await market.searchUniversal(q);
    res.json({ query: q, items });
  } catch (err) {
    next(err);
  }
});

app.get('/api/chart-universal', requireAuth, ensureMarketMiddleware, async (req, res, next) => {
  try {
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
  } catch (err) {
    next(err);
  }
});

app.get('/api/chart/:scriptId', requireAuth, ensureMarketMiddleware, (req, res) => {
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

app.get('/api/settings', requireAuth, ensureMarketMiddleware, (_req, res) => {
  res.json(currentSettings);
});

app.put('/api/settings', requireAuth, ensureMarketMiddleware, (req, res) => {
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
  tickLoopRestarter();
  const snapshot = engine.getDashboardSnapshot();
  broadcastFn({ type: 'SNAPSHOT', snapshot } satisfies SignalEventPacket);
  res.json(snapshot);
});

app.post('/api/settings/reset', requireAuth, ensureMarketMiddleware, (_req, res) => {
  currentSettings = structuredClone(DEFAULT_SETTINGS);
  saveSettings(currentSettings);
  tickLoopRestarter();
  const snapshot = engine.getDashboardSnapshot();
  broadcastFn({ type: 'SNAPSHOT', snapshot } satisfies SignalEventPacket);
  res.json(snapshot);
});

app.post('/api/signals/:id/pin', requireAuth, ensureMarketMiddleware, (req, res) => {
  const sigId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const updated = engine.togglePin(sigId);
  if (!updated) {
    res.status(404).json({ error: 'Signal not found' });
    return;
  }
  const snapshot = engine.getDashboardSnapshot();
  broadcastFn({ type: 'SNAPSHOT', snapshot } satisfies SignalEventPacket);
  res.json(updated);
});

app.post('/api/signals/:id/close', requireAuth, ensureMarketMiddleware, (req, res) => {
  const sigId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const outcome = req.body?.outcome === 'TGT1' ? 'TGT1' : 'EXIT';
  const closed = engine.manualCloseSignal(sigId, outcome);
  if (!closed) {
    res.status(404).json({ error: 'Signal not found' });
    return;
  }
  const snapshot = engine.getDashboardSnapshot();
  broadcastFn({ type: 'SNAPSHOT', snapshot } satisfies SignalEventPacket);
  res.json(closed);
});

app.post('/api/scan', requireAuth, ensureMarketMiddleware, (_req, res) => {
  const created = [];
  for (const script of currentSettings.scripts) {
    if (!script.enabled || script.isReferenceOnly || script.segment === 'COMEX') continue;
    const sig = engine.evaluateScriptForNewSignal(script.id, Date.now(), true);
    if (sig) created.push(sig);
  }
  const snapshot = engine.getDashboardSnapshot();
  broadcastFn({ type: 'SNAPSHOT', snapshot } satisfies SignalEventPacket);
  res.json({ createdCount: created.length, created, snapshot });
});

app.post('/api/feed-mode', requireAuth, ensureMarketMiddleware, (req, res) => {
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
  broadcastFn({ type: 'SNAPSHOT', snapshot } satisfies SignalEventPacket);
  res.json(snapshot);
});

// Ensure all API errors always return structured JSON (never HTML 500 pages)
app.use(
  '/api',
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    const rawStatus =
      err && typeof err === 'object'
        ? Number((err as { status?: unknown; statusCode?: unknown }).status ?? (err as { statusCode?: unknown }).statusCode)
        : NaN;
    const status = Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus <= 599 ? rawStatus : 500;
    const message =
      err instanceof Error && err.message ? err.message : 'Internal server error';
    if (status >= 500) {
      console.error('[API Error]', err);
    }
    if (!res.headersSent) {
      res.status(status).json({ ok: false, error: message });
    }
  }
);
