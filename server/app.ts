import express from 'express';
import cors from 'cors';
import {
  ModuleSettings,
  OptionSide,
  SignalEventItem,
  SignalEventPacket,
  TickUpdatePacket,
} from '../shared/types.ts';
import { isContractOverResult, isOpenForTipsTab } from '../shared/tipsRules.ts';
import { isDdMmmYyyyTradingDay } from '../shared/marketHolidays.ts';
import { DEFAULT_SETTINGS } from './defaults.ts';
import {
  changePassword,
  initAuth,
  logoutSession,
  SessionInfo,
  verifyGoogleLogin,
  verifyLogin,
  verifySessionDetails,
} from './auth.ts';
import {
  deduplicateStoreSignals,
  loadSettings,
  loadStore,
  purgeExpiredContractOver,
  purgeOldMassages,
  replaceLifetimeLedger,
  saveSettings,
  saveStore,
} from './storage.ts';
import { getIstParts, analyzeScriptIndicators } from './indicators.ts';
import { getTradingSessionStatus } from './marketHours.ts';
import { MarketDataManager } from './marketData.ts';
import {
  flushPendingPushes,
  getPushStatusAsync,
  queuePushToAll,
  removePushSubscriptionAsync,
  replacePushSubscriptionEndpointAsync,
  savePushSubscriptionAsync,
  sendPushToAll,
} from './pushService.ts';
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
market.setOpenSignalStrikesProvider(() =>
  store.openSignals.map((s) => ({
    scriptId: s.scriptId,
    strike: s.strikePrice,
    side: s.callPut,
  }))
);

const recentSignalEvents: SignalEventItem[] = [];
const MAX_RECENT_EVENTS = 50;
const RECENT_EVENT_TTL_MS = 90_000;

function recordSignalEvent(pkt: SignalEventPacket): void {
  if (pkt.type !== 'NEW_SIGNAL' && pkt.type !== 'SIGNAL_CLOSED' && pkt.type !== 'SIGNAL_UPDATED') {
    return;
  }
  const now = Date.now();
  const sigId = pkt.signal?.id || 'global';
  const bucket = Math.floor(now / 10_000);
  const eventId = `${pkt.type}-${sigId}-${pkt.type === 'SIGNAL_UPDATED' ? bucket : 'once'}`;
  if (recentSignalEvents.some((e) => e.eventId === eventId)) return;
  recentSignalEvents.unshift({
    eventId,
    timestamp: now,
    type: pkt.type,
    signal: pkt.signal ? { ...pkt.signal } : undefined,
    alertTitle: pkt.alertTitle,
    alertMessage: pkt.alertMessage,
  });
  while (recentSignalEvents.length > MAX_RECENT_EVENTS) {
    recentSignalEvents.pop();
  }
}

export const engine = new SignalEngine(
  market,
  store,
  () => currentSettings,
  (pkt: SignalEventPacket) => {
    recordSignalEvent(pkt);
    broadcastFn(pkt);
    if (
      (pkt.type === 'NEW_SIGNAL' || pkt.type === 'SIGNAL_CLOSED' || pkt.type === 'SIGNAL_UPDATED') &&
      pkt.alertTitle &&
      pkt.alertMessage
    ) {
      const targetUrl = pkt.signal?.scriptId
        ? `/chart/${encodeURIComponent(pkt.signal.scriptId)}?signal=${encodeURIComponent(pkt.signal.id)}`
        : '/tips';
      queuePushToAll({
        title: pkt.alertTitle,
        body: pkt.alertMessage,
        tag: pkt.signal ? `sig-${pkt.signal.id}-${pkt.type}` : `callput-${Date.now()}`,
        url: targetUrl,
        data: {
          type: pkt.type,
          signalId: pkt.signal?.id,
          scriptId: pkt.signal?.scriptId,
        },
      });
    }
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

  const activeSignalEvents = recentSignalEvents.filter(
    (e) => nowMs - e.timestamp <= RECENT_EVENT_TTL_MS
  );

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
    signalEvents: activeSignalEvents.length > 0 ? activeSignalEvents : undefined,
    accuracy: engine.getAccuracy(),
    accuracyInd1: engine.getAccuracyByType("Rahul's Ind 1"),
    accuracyInd2: engine.getAccuracyByType("Rahul's Ind 2"),
    mcxStatus: engine.computeMcxStatus(nowMs),
    tradingStatus: getTradingSessionStatus(nowMs),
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

function getRequestSession(req: express.Request): SessionInfo | null {
  return verifySessionDetails(extractBearerToken(req));
}

const requireAuth: express.RequestHandler = (req, res, next) => {
  const session = getRequestSession(req);
  if (!session) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  (req as express.Request & { sessionInfo?: SessionInfo }).sessionInfo = session;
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

app.post('/api/auth/google', async (req, res) => {
  const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken : '';
  const result = await verifyGoogleLogin(idToken);
  if (!result.ok) {
    res.status(result.status).json({ ok: false, error: result.error });
    return;
  }
  res.json({
    ok: true,
    token: result.token,
    loginId: result.loginId,
    email: result.email,
    provider: 'google',
  });
});

app.get('/api/auth/me', (req, res) => {
  const session = getRequestSession(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Unauthorized' });
    return;
  }
  res.json({
    ok: true,
    loginId: session.loginId,
    email: session.email,
    provider: session.provider,
  });
});

// Web Push public key & device subscription management
app.get('/api/push/config', async (req, res) => {
  const refresh = req.query.refresh === '1';
  const status = await getPushStatusAsync(refresh);
  res.json({
    ok: true,
    publicKey: status.publicKey,
    configured: status.configured,
    subscriptionCount: status.subscriptionCount,
    firestoreSyncEnabled: status.firestoreSyncEnabled,
    firestoreConnected: status.firestoreConnected,
    firestoreError: status.firestoreError,
    vapidKeypairValid: status.vapidKeypairValid,
    vapidError: status.vapidError,
    missingEnv: status.missingEnv,
  });
});

app.post('/api/push/subscribe', requireAuth, async (req, res) => {
  const session = (req as express.Request & { sessionInfo?: SessionInfo }).sessionInfo;
  const sub = req.body?.subscription ?? req.body;
  const endpoint = typeof sub?.endpoint === 'string' ? sub.endpoint.trim() : '';
  const p256dh = typeof sub?.keys?.p256dh === 'string' ? sub.keys.p256dh.trim() : '';
  const authKey = typeof sub?.keys?.auth === 'string' ? sub.keys.auth.trim() : '';
  if (!endpoint || !p256dh || !authKey || !endpoint.startsWith('https://')) {
    res.status(400).json({ ok: false, error: 'Invalid push subscription payload' });
    return;
  }
  const { record, firestoreSaved, firestoreError } = await savePushSubscriptionAsync({
    endpoint,
    expirationTime: typeof sub?.expirationTime === 'number' ? sub.expirationTime : null,
    keys: { p256dh, auth: authKey },
    userEmail: session?.email,
    loginId: session?.loginId,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
  });
  const status = await getPushStatusAsync(false);
  res.json({ ok: true, subscription: record, firestoreSaved, firestoreError, status });
});

app.post('/api/push/resubscribe', async (req, res) => {
  const oldEndpoint = typeof req.body?.oldEndpoint === 'string' ? req.body.oldEndpoint.trim() : '';
  const sub = req.body?.subscription;
  const endpoint = typeof sub?.endpoint === 'string' ? sub.endpoint.trim() : '';
  const p256dh = typeof sub?.keys?.p256dh === 'string' ? sub.keys.p256dh.trim() : '';
  const authKey = typeof sub?.keys?.auth === 'string' ? sub.keys.auth.trim() : '';
  if (!oldEndpoint.startsWith('https://') || !endpoint.startsWith('https://') || !p256dh || !authKey) {
    res.status(400).json({ ok: false, error: 'Invalid resubscribe payload' });
    return;
  }
  const ok = await replacePushSubscriptionEndpointAsync(oldEndpoint, {
    endpoint,
    expirationTime: typeof sub?.expirationTime === 'number' ? sub.expirationTime : null,
    keys: { p256dh, auth: authKey },
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
  });
  if (!ok) {
    res.status(404).json({ ok: false, error: 'Prior subscription not found' });
    return;
  }
  res.json({ ok: true });
});

app.post('/api/push/unsubscribe', requireAuth, async (req, res) => {
  const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
  if (!endpoint) {
    res.status(400).json({ ok: false, error: 'endpoint is required' });
    return;
  }
  const removed = await removePushSubscriptionAsync(endpoint);
  res.json({ ok: true, removed, status: await getPushStatusAsync(true) });
});

app.post('/api/push/test', requireAuth, async (_req, res) => {
  const result = await sendPushToAll(
    {
      title: "Rahul's Call-Put • Push Alerts Active",
      body: 'Trading notifications are active across all your signed-in devices.',
      tag: `callput-test-${Date.now()}`,
      url: '/tips',
    },
    { bypassCache: true }
  );
  res.json({ ok: true, ...result });
});

// Background cron scan endpoint for Vercel Pro cron or external 1-min schedulers (keeps closed-app pushes working 24/7)
const handleCronScan: express.RequestHandler = async (req, res, next) => {
  const cronSecret = (process.env.CRON_SECRET || '').trim();
  if (cronSecret) {
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const querySecret = typeof req.query.secret === 'string' ? req.query.secret.trim() : '';
    const isVercelCron = req.headers['x-vercel-cron'] === '1';
    if (!isVercelCron && bearer !== cronSecret && querySecret !== cronSecret) {
      res.status(401).json({ ok: false, error: 'Unauthorized cron request' });
      return;
    }
  }
  try {
    await ensureMarketInitialized(!IS_SERVERLESS);
    await market.refreshLiveOnDemand();
    const pkt = runTickCycle(true);
    const created = [];
    for (const script of currentSettings.scripts) {
      if (!script.enabled || script.isReferenceOnly || script.segment === 'COMEX') continue;
      const sig = engine.evaluateScriptForNewSignal(script.id, Date.now(), false);
      if (sig) created.push(sig);
    }
    await flushPendingPushes();
    const status = await getPushStatusAsync();
    res.json({
      ok: true,
      scannedAt: Date.now(),
      openSignals: pkt.signalUpdates.length,
      createdCount: created.length,
      pushStatus: status,
    });
  } catch (err) {
    next(err);
  }
};
app.get('/api/cron/scan', handleCronScan);
app.post('/api/cron/scan', handleCronScan);

// Hydrate server memory from Firestore after cold starts or on new devices
app.post('/api/store/hydrate', requireAuth, ensureMarketMiddleware, (req, res) => {
  const body = req.body ?? {};
  let changed = false;

  if (body.settings && typeof body.settings === 'object' && body.settings.indices && body.settings.mcx && body.settings.stocks) {
    const incoming = body.settings as ModuleSettings;
    currentSettings = {
      indices: { ...DEFAULT_SETTINGS.indices, ...incoming.indices },
      mcx: { ...DEFAULT_SETTINGS.mcx, ...incoming.mcx },
      stocks: { ...DEFAULT_SETTINGS.stocks, ...incoming.stocks },
      aiDigital: { ...DEFAULT_SETTINGS.aiDigital, ...incoming.aiDigital },
      execution: {
        ...DEFAULT_SETTINGS.execution,
        ...incoming.execution,
        onTarget1Behavior: 'TRAIL_TO_TGT2',
        tickIntervalMs: Math.min(250, Math.max(200, incoming.execution?.tickIntervalMs ?? 200)),
      },
      scripts:
        Array.isArray(incoming.scripts) && incoming.scripts.length > 0
          ? incoming.scripts
          : currentSettings.scripts,
    };
    saveSettings(currentSettings);
    changed = true;
  }

  if (Array.isArray(body.openSignals) && body.openSignals.length > 0 && store.openSignals.length === 0) {
    store.openSignals = body.openSignals.filter((s: { result?: string; expDate?: string }) =>
      s &&
      typeof s === 'object' &&
      isOpenForTipsTab({ result: (s.result ?? 'OPEN') as 'OPEN' }) &&
      (!s.expDate || isDdMmmYyyyTradingDay(s.expDate))
    );
    changed = true;
  }
  if (Array.isArray(body.contractOverSignals) && body.contractOverSignals.length > 0) {
    const existingOverIds = new Set(store.contractOverSignals.map((s) => s.id));
    const existingOpenIds = new Set(store.openSignals.map((s) => s.id));
    for (const s of body.contractOverSignals) {
      if (!s || !s.id) continue;
      if (s.expDate && !isDdMmmYyyyTradingDay(s.expDate)) continue;
      if (isContractOverResult(s.result)) {
        if (!existingOverIds.has(s.id)) {
          store.contractOverSignals.push(s);
          existingOverIds.add(s.id);
          changed = true;
        }
      } else if (s.result === 'Tgt -1 Achieve' && !existingOpenIds.has(s.id) && !existingOverIds.has(s.id)) {
        // Legacy Tgt-1 entry stays in Tips Tab until SL Hit or Tgt -2 Achieve
        store.openSignals.push({
          ...s,
          t1Hit: true,
          result: 'OPEN',
          closedAt: undefined,
          suggestion: s.suggestion || `Tgt-1 Hit • Hold for Target-2 (₹${s.target2})`,
        });
        existingOpenIds.add(s.id);
        changed = true;
      }
    }
  }
  if (body.dailyArchive && typeof body.dailyArchive === 'object') {
    for (const [k, v] of Object.entries(body.dailyArchive)) {
      if (v && !store.dailyArchive[k]) {
        store.dailyArchive[k] = v as typeof store.dailyArchive[string];
        changed = true;
      }
    }
  }
  if (Array.isArray(body.massages) && body.massages.length > 0) {
    const existingIds = new Set(store.massages.map((m) => m.id));
    for (const m of body.massages) {
      if (m && m.id && !existingIds.has(m.id)) {
        store.massages.push(m);
        existingIds.add(m.id);
        changed = true;
      }
    }
  }
  if (body.lifetime && typeof body.lifetime === 'object') {
    replaceLifetimeLedger(body.lifetime);
    changed = true;
  }

  if (changed) {
    deduplicateStoreSignals(store);
    purgeOldMassages(store);
    saveStore(store);
  }
  const snapshot = engine.getDashboardSnapshot();
  broadcastFn({ type: 'SNAPSHOT', snapshot } satisfies SignalEventPacket);
  res.json({ ok: true, hydrated: changed, snapshot });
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
    // Critical on Vercel serverless: wait for any queued Web Push calls before freezing lambda
    await flushPendingPushes(9000);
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
      onTarget1Behavior: 'TRAIL_TO_TGT2',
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

app.post('/api/signals/:id/close', requireAuth, ensureMarketMiddleware, async (req, res) => {
  const sigId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const outcome = req.body?.outcome === 'TGT1' ? 'TGT1' : 'EXIT';
  const closed = engine.manualCloseSignal(sigId, outcome);
  if (!closed) {
    res.status(404).json({ error: 'Signal not found' });
    return;
  }
  await flushPendingPushes(9000);
  const snapshot = engine.getDashboardSnapshot();
  broadcastFn({ type: 'SNAPSHOT', snapshot } satisfies SignalEventPacket);
  res.json(closed);
});

app.post('/api/scan', requireAuth, ensureMarketMiddleware, async (_req, res) => {
  const created = [];
  for (const script of currentSettings.scripts) {
    if (!script.enabled || script.isReferenceOnly || script.segment === 'COMEX') continue;
    const sig = engine.evaluateScriptForNewSignal(script.id, Date.now(), true);
    if (sig) created.push(sig);
  }
  await flushPendingPushes(9000);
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
