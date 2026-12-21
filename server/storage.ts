import fs from 'node:fs';
import path from 'node:path';
import {
  AccuracyMetrics,
  DailyPositionRow,
  IndicatorEngineType,
  LifetimeBestSummary,
  LifetimeScriptStat,
  MassageEntry,
  ModuleSettings,
  TradeSignal,
} from '../shared/types.ts';
import { DEFAULT_SETTINGS } from './defaults.ts';
import { getIstParts } from './indicators.ts';
import { isDdMmmYyyyTradingDay } from '../shared/marketHolidays.ts';

const DATA_DIR =
  process.env.DATA_DIR ||
  (process.env.VERCEL
    ? path.join('/tmp', 'callput-data')
    : path.resolve(process.cwd(), 'data'));
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');
const STORE_PATH = path.join(DATA_DIR, 'store.json');
const LIFETIME_PATH = path.join(DATA_DIR, 'lifetime_script_stats.json');

interface LifetimeLedgerFile {
  recordedIds: string[];
  recordedDedupKeys?: string[];
  stats: Record<string, LifetimeScriptStat>;
  lastUpdatedDate: string;
}

/**
 * Canonical cross-engine duplicate key across ALL indicator types (Rahul's Ind 1 & Rahul's Ind 2):
 * same script + same date + same time + same entry price.
 */
export function normalizeSignalDedupKey(
  sig: Pick<TradeSignal, 'scriptId' | 'scriptName' | 'date' | 'time' | 'entry'>
): string {
  const scriptKey = String(sig.scriptId || sig.scriptName || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
  const dateKey = String(sig.date || '').trim();
  const timeKey = String(sig.time || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ');
  const entryKey = Number(sig.entry).toFixed(2);
  return `${scriptKey}|${dateKey}|${timeKey}|${entryKey}`;
}

/**
 * Automatically deletes any duplicate signals across ALL types (Rahul's Ind 1 & Rahul's Ind 2)
 * that share the exact same script, date, time, and entry price.
 * Keeps the earliest created entry (preferring a resolved CONTRACT OVER entry on equal timestamp),
 * and also removes matching duplicate NEW_SIGNAL massages.
 */
export function deduplicateStoreSignals(store: PersistedStore): number {
  type TaggedSignal = { bucket: 'OPEN' | 'OVER'; sig: TradeSignal };
  const combined: TaggedSignal[] = [
    ...store.contractOverSignals.map((sig) => ({ bucket: 'OVER' as const, sig })),
    ...store.openSignals.map((sig) => ({ bucket: 'OPEN' as const, sig })),
  ];

  // Sort earliest first; tie-break resolved CONTRACT OVER before OPEN
  combined.sort((a, b) => {
    if (a.sig.createdAt !== b.sig.createdAt) return a.sig.createdAt - b.sig.createdAt;
    if (a.bucket !== b.bucket) return a.bucket === 'OVER' ? -1 : 1;
    return 0;
  });

  const seenKeys = new Set<string>();
  const keptOpenIds = new Set<string>();
  const keptOverIds = new Set<string>();
  const removedIds = new Set<string>();

  for (const item of combined) {
    const key = normalizeSignalDedupKey(item.sig);
    if (seenKeys.has(key)) {
      removedIds.add(item.sig.id);
      continue;
    }
    seenKeys.add(key);
    if (item.bucket === 'OVER') keptOverIds.add(item.sig.id);
    else keptOpenIds.add(item.sig.id);
  }

  let removedCount = removedIds.size;
  if (removedCount > 0) {
    store.openSignals = store.openSignals.filter((s) => keptOpenIds.has(s.id));
    store.contractOverSignals = store.contractOverSignals.filter((s) => keptOverIds.has(s.id));
  }

  // Also deduplicate NEW_SIGNAL massages matching removed IDs or same (script, date, time, entry)
  const seenMsgKeys = new Set<string>();
  const beforeMsgs = store.massages.length;
  store.massages = store.massages.filter((m) => {
    if (m.signalSnapshot && removedIds.has(m.signalSnapshot.id)) return false;
    if (m.kind === 'NEW_SIGNAL' && m.signalSnapshot) {
      const mKey = normalizeSignalDedupKey(m.signalSnapshot);
      if (seenMsgKeys.has(mKey)) return false;
      seenMsgKeys.add(mKey);
    }
    return true;
  });
  const removedMsgs = beforeMsgs - store.massages.length;

  if (removedCount > 0 || removedMsgs > 0) {
    console.log(
      `[DEDUP] Auto-deleted ${removedCount} duplicate signal(s) and ${removedMsgs} duplicate massage(s)`
    );
    saveStore(store);
  }

  return removedCount;
}

export interface PersistedStore {
  version?: number;
  openSignals: TradeSignal[];
  contractOverSignals: TradeSignal[];
  dailyArchive: Record<string, DailyPositionRow>; // permanent archived counts for days beyond 10-day window
  massages: MassageEntry[]; // 1-day retention: auto-deleted at 12:00 AM midnight IST
}

function ensureDataDir(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  } catch {
    // ignore read-only filesystem errors in serverless environments
  }
}

export function loadSettings(): ModuleSettings {
  ensureDataDir();
  if (!fs.existsSync(CONFIG_PATH)) {
    saveSettings(DEFAULT_SETTINGS);
    return structuredClone(DEFAULT_SETTINGS);
  }
  try {
    const raw = fs.readFileSync(CONFIG_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<ModuleSettings>;
    const existingScripts =
      Array.isArray(parsed.scripts) && parsed.scripts.length > 0
        ? [...parsed.scripts]
        : structuredClone(DEFAULT_SETTINGS.scripts);
    // Ensure new live USD reference boxes (XAUUSD, XAGUSD) exist and MCX strike steps match real exchange contracts
    for (const s of existingScripts) {
      if (s.id === 'GOLDM' && s.strikeStep !== 500) {
        s.strikeStep = 500;
        s.expiryWeekday = 2;
      } else if (s.id === 'SILVERM' && s.strikeStep !== 1000) {
        s.strikeStep = 1000;
        s.expiryWeekday = 1;
      }
    }
    for (const defScript of DEFAULT_SETTINGS.scripts) {
      if (
        (defScript.id === 'XAUUSD' || defScript.id === 'XAGUSD') &&
        !existingScripts.some((s) => s.id === defScript.id)
      ) {
        existingScripts.push(structuredClone(defScript));
      }
    }
    return {
      indices: { ...DEFAULT_SETTINGS.indices, ...parsed.indices },
      mcx: { ...DEFAULT_SETTINGS.mcx, ...parsed.mcx },
      stocks: { ...DEFAULT_SETTINGS.stocks, ...parsed.stocks },
      aiDigital: { ...DEFAULT_SETTINGS.aiDigital, ...parsed.aiDigital },
      execution: { ...DEFAULT_SETTINGS.execution, ...parsed.execution },
      scripts: existingScripts,
    };
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveSettings(settings: ModuleSettings): void {
  try {
    ensureDataDir();
    const tmp = `${CONFIG_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(settings, null, 2), 'utf-8');
    fs.renameSync(tmp, CONFIG_PATH);
  } catch {
    // ignore persistence errors on ephemeral/read-only filesystems
  }
}

export function loadStore(): PersistedStore {
  ensureDataDir();
  if (!fs.existsSync(STORE_PATH)) {
    const empty: PersistedStore = {
      version: 7,
      openSignals: [],
      contractOverSignals: [],
      dailyArchive: {},
      massages: [],
    };
    saveStore(empty);
    return empty;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<PersistedStore>;
    // Reset pre-v7 store once so no early Tgt -1 Achieve closes exist in Tips Tab / Contract Over
    if (parsed.version !== 7) {
      const fresh: PersistedStore = {
        version: 7,
        openSignals: [],
        contractOverSignals: [],
        dailyArchive: {},
        massages: [],
      };
      saveStore(fresh);
      return fresh;
    }
    const loaded: PersistedStore = {
      version: 7,
      openSignals: Array.isArray(parsed.openSignals) ? parsed.openSignals : [],
      contractOverSignals: Array.isArray(parsed.contractOverSignals)
        ? parsed.contractOverSignals
        : [],
      dailyArchive:
        parsed.dailyArchive && typeof parsed.dailyArchive === 'object'
          ? parsed.dailyArchive
          : {},
      massages: Array.isArray(parsed.massages) ? parsed.massages : [],
    };
    deduplicateStoreSignals(loaded);
    purgeInvalidExpirySignals(loaded);
    return loaded;
  } catch {
    return {
      version: 7,
      openSignals: [],
      contractOverSignals: [],
      dailyArchive: {},
      massages: [],
    };
  }
}

/**
 * Removes any stale signal whose option expiry date falls on a weekend or Indian trading holiday
 * (for example, legacy MCX entries created with synthetic holiday expiry 25DEC2026).
 */
export function purgeInvalidExpirySignals(store: PersistedStore): number {
  const isValidSig = (sig: TradeSignal): boolean =>
    !sig.expDate || isDdMmmYyyyTradingDay(sig.expDate);
  const beforeOpen = store.openSignals.length;
  const beforeOver = store.contractOverSignals.length;
  store.openSignals = store.openSignals.filter(isValidSig);
  store.contractOverSignals = store.contractOverSignals.filter(isValidSig);
  const removed = (beforeOpen - store.openSignals.length) + (beforeOver - store.contractOverSignals.length);
  if (removed > 0) {
    console.log(`[EXPIRY-GUARD] Removed ${removed} legacy signal(s) with holiday/invalid expiry date`);
    saveStore(store);
  }
  return removed;
}

/**
 * Deletes all Massages from previous days whenever IST clock crosses 12:00 AM midnight.
 */
export function purgeOldMassages(store: PersistedStore, nowMs = Date.now()): boolean {
  const todayKey = getIstParts(nowMs).dateKey;
  const before = store.massages.length;
  const kept = store.massages.filter((m) => m.istDateKey === todayKey);
  if (kept.length !== before) {
    store.massages = kept;
    saveStore(store);
    return true;
  }
  return false;
}

export function saveStore(store: PersistedStore): void {
  try {
    ensureDataDir();
    const tmp = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf-8');
    fs.renameSync(tmp, STORE_PATH);
  } catch {
    // ignore persistence errors on ephemeral/read-only filesystems
  }
}

export function toSortKey(ddMmYyyy: string): string {
  const [dd, mm, yyyy] = ddMmYyyy.split('/');
  if (!dd || !mm || !yyyy) return ddMmYyyy;
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Purges CONTRACT OVER signals older than retentionDays (10 days),
 * while preserving their aggregate metrics permanently in dailyArchive.
 */
export function purgeExpiredContractOver(
  store: PersistedStore,
  retentionDays: number,
  nowMs = Date.now()
): boolean {
  const maxAgeMs = retentionDays * 24 * 60 * 60 * 1000;
  const kept: TradeSignal[] = [];
  let changed = false;

  for (const sig of store.contractOverSignals) {
    // Always ensure permanently saved in lifetime_script_stats.json BEFORE any >10-day purge!
    recordClosedSignalInLifetime(sig);
    const refTime = sig.closedAt ?? sig.createdAt;
    if (nowMs - refTime > maxAgeMs) {
      changed = true;
      // Archive into permanent dailyArchive before deleting from Contract Over
      const existing = store.dailyArchive[sig.date] ?? {
        date: sig.date,
        sortKey: toSortKey(sig.date),
        totalSuggestions: 0,
        successEntry: 0,
        failEntry: 0,
        openPosition: 0,
        profitRs: 0,
        lossRs: 0,
        netPosition: 0,
        ind1ProfitRs: 0,
        ind1LossRs: 0,
        ind2ProfitRs: 0,
        ind2LossRs: 0,
      };
      const isInd1 = sig.signalType === "Rahul's Ind 1";
      existing.totalSuggestions += 1;
      if (sig.result === 'Tgt -1 Achieve' || sig.result === 'Tgt -2 Achieve') {
        const amt = Math.max(0, Math.round(sig.pnl));
        existing.successEntry += 1;
        existing.profitRs += amt;
        if (isInd1) existing.ind1ProfitRs = (existing.ind1ProfitRs ?? 0) + amt;
        else existing.ind2ProfitRs = (existing.ind2ProfitRs ?? 0) + amt;
      } else if (sig.result === 'SL Hit') {
        const amt = Math.max(0, Math.round(Math.abs(sig.pnl)));
        existing.failEntry += 1;
        existing.lossRs += amt;
        if (isInd1) existing.ind1LossRs = (existing.ind1LossRs ?? 0) + amt;
        else existing.ind2LossRs = (existing.ind2LossRs ?? 0) + amt;
      }
      existing.netPosition = existing.profitRs - existing.lossRs;
      store.dailyArchive[sig.date] = existing;
    } else {
      kept.push(sig);
    }
  }

  if (changed) {
    store.contractOverSignals = kept;
    saveStore(store);
  }
  return changed;
}

export function buildDailyPositions(store: PersistedStore): DailyPositionRow[] {
  const map = new Map<string, DailyPositionRow>();

  // Start with permanently archived totals from purged >10-day contracts
  for (const [date, row] of Object.entries(store.dailyArchive)) {
    map.set(date, { ...row });
  }

  const addSignalToDay = (sig: TradeSignal) => {
    const row = map.get(sig.date) ?? {
      date: sig.date,
      sortKey: toSortKey(sig.date),
      totalSuggestions: 0,
      successEntry: 0,
      failEntry: 0,
      openPosition: 0,
      profitRs: 0,
      lossRs: 0,
      netPosition: 0,
      ind1ProfitRs: 0,
      ind1LossRs: 0,
      ind2ProfitRs: 0,
      ind2LossRs: 0,
    };
    const isInd1 = sig.signalType === "Rahul's Ind 1";
    row.totalSuggestions += 1;
    if (sig.result === 'OPEN') {
      row.openPosition += 1;
    } else if (sig.result === 'Tgt -1 Achieve' || sig.result === 'Tgt -2 Achieve') {
      const amt = Math.max(0, Math.round(sig.pnl));
      row.successEntry += 1;
      row.profitRs += amt;
      if (isInd1) row.ind1ProfitRs = (row.ind1ProfitRs ?? 0) + amt;
      else row.ind2ProfitRs = (row.ind2ProfitRs ?? 0) + amt;
    } else if (sig.result === 'SL Hit') {
      const amt = Math.max(0, Math.round(Math.abs(sig.pnl)));
      row.failEntry += 1;
      row.lossRs += amt;
      if (isInd1) row.ind1LossRs = (row.ind1LossRs ?? 0) + amt;
      else row.ind2LossRs = (row.ind2LossRs ?? 0) + amt;
    }
    row.netPosition = row.profitRs - row.lossRs;
    map.set(sig.date, row);
  };

  for (const sig of store.openSignals) addSignalToDay(sig);
  for (const sig of store.contractOverSignals) addSignalToDay(sig);

  return Array.from(map.values()).sort((a, b) =>
    b.sortKey.localeCompare(a.sortKey)
  );
}

export function computeAccuracyMetrics(store: PersistedStore): AccuracyMetrics {
  const daily = buildDailyPositions(store);
  let totalSuggestions = 0;
  let successCount = 0;
  let failCount = 0;
  let openCount = 0;
  let totalProfitRs = 0;
  let totalLossRs = 0;

  for (const d of daily) {
    totalSuggestions += d.totalSuggestions;
    successCount += d.successEntry;
    failCount += d.failEntry;
    openCount += d.openPosition;
    totalProfitRs += d.profitRs;
    totalLossRs += d.lossRs;
  }

  let tgt1Count = 0;
  let tgt2Count = 0;
  for (const s of store.contractOverSignals) {
    if (s.result === 'Tgt -1 Achieve') tgt1Count += 1;
    if (s.result === 'Tgt -2 Achieve') tgt2Count += 1;
  }

  const closedCount = successCount + failCount;
  const accuracyPct =
    closedCount > 0 ? Math.round((successCount / closedCount) * 1000) / 10 : 0;

  return {
    totalSuggestions,
    successCount,
    failCount,
    openCount,
    accuracyPct,
    totalProfitRs,
    totalLossRs,
    netPnlRs: totalProfitRs - totalLossRs,
    tgt1Count,
    tgt2Count,
  };
}

export function computeAccuracyMetricsByType(
  store: PersistedStore,
  signalType: IndicatorEngineType
): AccuracyMetrics {
  let successCount = 0;
  let failCount = 0;
  let openCount = 0;
  let totalProfitRs = 0;
  let totalLossRs = 0;
  let tgt1Count = 0;
  let tgt2Count = 0;

  for (const s of store.openSignals) {
    if ((s.signalType || "Rahul's Ind 2") !== signalType) continue;
    openCount += 1;
  }

  for (const s of store.contractOverSignals) {
    if ((s.signalType || "Rahul's Ind 2") !== signalType) continue;
    if (s.result === 'Tgt -1 Achieve') {
      successCount += 1;
      tgt1Count += 1;
      totalProfitRs += Math.max(0, Math.round(s.pnl));
    } else if (s.result === 'Tgt -2 Achieve') {
      successCount += 1;
      tgt2Count += 1;
      totalProfitRs += Math.max(0, Math.round(s.pnl));
    } else if (s.result === 'SL Hit') {
      failCount += 1;
      totalLossRs += Math.max(0, Math.round(Math.abs(s.pnl)));
    }
  }

  const totalSuggestions = successCount + failCount + openCount;
  const closedCount = successCount + failCount;
  const accuracyPct =
    closedCount > 0 ? Math.round((successCount / closedCount) * 1000) / 10 : 0;

  return {
    totalSuggestions,
    successCount,
    failCount,
    openCount,
    accuracyPct,
    totalProfitRs,
    totalLossRs,
    netPnlRs: totalProfitRs - totalLossRs,
    tgt1Count,
    tgt2Count,
  };
}

// =========================================================================
// PERMANENT LIFETIME SCRIPT PERFORMANCE LEDGER (NEVER PURGED OR DELETED!)
// Saved separately in data/lifetime_script_stats.json across days & resets
// =========================================================================
let cachedLifetime: LifetimeLedgerFile | null = null;

function loadLifetimeLedger(): LifetimeLedgerFile {
  if (cachedLifetime) return cachedLifetime;
  ensureDataDir();
  if (!fs.existsSync(LIFETIME_PATH)) {
    const empty: LifetimeLedgerFile = {
      recordedIds: [],
      recordedDedupKeys: [],
      stats: {},
      lastUpdatedDate: getIstParts(Date.now()).ddMmYyyy,
    };
    saveLifetimeLedger(empty);
    cachedLifetime = empty;
    return empty;
  }
  try {
    const raw = fs.readFileSync(LIFETIME_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<LifetimeLedgerFile>;
    const ledger: LifetimeLedgerFile = {
      recordedIds: Array.isArray(parsed.recordedIds) ? parsed.recordedIds : [],
      recordedDedupKeys: Array.isArray(parsed.recordedDedupKeys) ? parsed.recordedDedupKeys : [],
      stats: parsed.stats && typeof parsed.stats === 'object' ? parsed.stats : {},
      lastUpdatedDate: parsed.lastUpdatedDate || getIstParts(Date.now()).ddMmYyyy,
    };
    cachedLifetime = ledger;
    return ledger;
  } catch {
    const empty: LifetimeLedgerFile = {
      recordedIds: [],
      recordedDedupKeys: [],
      stats: {},
      lastUpdatedDate: getIstParts(Date.now()).ddMmYyyy,
    };
    cachedLifetime = empty;
    return empty;
  }
}

function saveLifetimeLedger(ledger: LifetimeLedgerFile): void {
  try {
    ensureDataDir();
    const tmp = `${LIFETIME_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(ledger, null, 2), 'utf-8');
    fs.renameSync(tmp, LIFETIME_PATH);
  } catch {
    // ignore persistence errors on ephemeral/read-only filesystems
  }
}

export function recordClosedSignalInLifetime(sig: TradeSignal): boolean {
  if (sig.result === 'OPEN') return false;
  const ledger = loadLifetimeLedger();
  if (!Array.isArray(ledger.recordedDedupKeys)) ledger.recordedDedupKeys = [];
  const dedupKey = normalizeSignalDedupKey(sig);

  if (ledger.recordedIds.includes(sig.id)) {
    // Backfill canonical dedup key for already-recorded trades without double-counting P/L
    if (!ledger.recordedDedupKeys.includes(dedupKey)) {
      ledger.recordedDedupKeys.push(dedupKey);
      saveLifetimeLedger(ledger);
    }
    return false;
  }
  if (ledger.recordedDedupKeys.includes(dedupKey)) {
    return false;
  }

  const signalType: IndicatorEngineType =
    sig.signalType === "Rahul's Ind 1" ? "Rahul's Ind 1" : "Rahul's Ind 2";
  const key = `${signalType}::${sig.scriptId}`;
  const todayStr = sig.date || getIstParts(sig.closedAt ?? Date.now()).ddMmYyyy;
  const cur: LifetimeScriptStat = ledger.stats[key] ?? {
    signalType,
    scriptId: sig.scriptId,
    scriptName: sig.scriptName,
    totalClosed: 0,
    wins: 0,
    losses: 0,
    profitRs: 0,
    lossRs: 0,
    netPnlRs: 0,
    accuracyPct: 0,
    lastUpdatedDate: todayStr,
    lastUpdatedMs: sig.closedAt ?? Date.now(),
  };

  cur.scriptName = sig.scriptName;
  cur.totalClosed += 1;
  if (sig.result === 'SL Hit') {
    cur.losses += 1;
    cur.lossRs += Math.max(0, Math.round(Math.abs(sig.pnl)));
  } else {
    cur.wins += 1;
    cur.profitRs += Math.max(0, Math.round(sig.pnl));
  }
  cur.netPnlRs = cur.profitRs - cur.lossRs;
  cur.accuracyPct = cur.totalClosed > 0 ? Math.round((cur.wins / cur.totalClosed) * 1000) / 10 : 0;
  cur.lastUpdatedDate = todayStr;
  cur.lastUpdatedMs = Math.max(cur.lastUpdatedMs, sig.closedAt ?? Date.now());

  ledger.stats[key] = cur;
  ledger.recordedIds.push(sig.id);
  ledger.recordedDedupKeys.push(dedupKey);
  ledger.lastUpdatedDate = getIstParts(Date.now()).ddMmYyyy;
  saveLifetimeLedger(ledger);
  return true;
}

export function syncAllClosedToLifetime(store: PersistedStore): number {
  let added = 0;
  for (const sig of store.contractOverSignals) {
    if (recordClosedSignalInLifetime(sig)) added += 1;
  }
  return added;
}

export function getLifetimeBestSummary(): LifetimeBestSummary {
  const ledger = loadLifetimeLedger();
  const sortFn = (a: LifetimeScriptStat, b: LifetimeScriptStat) => {
    if (b.netPnlRs !== a.netPnlRs) return b.netPnlRs - a.netPnlRs;
    if (b.profitRs !== a.profitRs) return b.profitRs - a.profitRs;
    return b.accuracyPct - a.accuracyPct;
  };
  const all = Object.values(ledger.stats);
  const ind1Ranking = all.filter((s) => s.signalType === "Rahul's Ind 1").sort(sortFn);
  const ind2Ranking = all.filter((s) => s.signalType === "Rahul's Ind 2").sort(sortFn);
  return {
    ind1Best: ind1Ranking[0] ?? null,
    ind2Best: ind2Ranking[0] ?? null,
    ind1Ranking,
    ind2Ranking,
    totalArchivedTrades: ledger.recordedIds.length,
    lastUpdatedDate: ledger.lastUpdatedDate,
  };
}

export function getLifetimeLedgerRaw(): LifetimeLedgerFile {
  return structuredClone(loadLifetimeLedger());
}

export function replaceLifetimeLedger(incoming: Partial<LifetimeLedgerFile>): void {
  if (!incoming || typeof incoming !== 'object') return;
  const current = loadLifetimeLedger();
  const mergedIds = Array.from(
    new Set([
      ...current.recordedIds,
      ...(Array.isArray(incoming.recordedIds) ? incoming.recordedIds : []),
    ])
  );
  const mergedKeys = Array.from(
    new Set([
      ...(Array.isArray(current.recordedDedupKeys) ? current.recordedDedupKeys : []),
      ...(Array.isArray(incoming.recordedDedupKeys) ? incoming.recordedDedupKeys : []),
    ])
  );
  const mergedStats: Record<string, LifetimeScriptStat> = { ...current.stats };
  if (incoming.stats && typeof incoming.stats === 'object') {
    for (const [k, v] of Object.entries(incoming.stats)) {
      if (!v || typeof v !== 'object') continue;
      const existing = mergedStats[k];
      if (!existing || (v.totalClosed ?? 0) >= existing.totalClosed) {
        mergedStats[k] = v;
      }
    }
  }
  const next: LifetimeLedgerFile = {
    recordedIds: mergedIds,
    recordedDedupKeys: mergedKeys,
    stats: mergedStats,
    lastUpdatedDate: incoming.lastUpdatedDate || current.lastUpdatedDate,
  };
  cachedLifetime = next;
  saveLifetimeLedger(next);
}

