import type { TradeSignal } from './types';
import { isContractOverResult, isOpenForTipsTab, sortTipsSignals } from './tipsRules';

export interface SignalTickUpdate {
  id: string;
  liveRate: number;
  pnl: number;
  underlyingLivePrice: number;
  suggestion: string;
  trailingSl?: number;
  t1Hit: boolean;
  chancePct: number;
}

/**
 * Produces a stable cross-instance signal key so multiple serverless instances
 * bootstrapping from the same real 5-minute candle recognize identical signals.
 */
export function canonicalSignalKey(
  sig: Pick<TradeSignal, 'scriptId' | 'scriptName' | 'signalType' | 'callPut' | 'entryCandleTime' | 'date' | 'time' | 'entry'>
): string {
  const scriptKey = String(sig.scriptId || sig.scriptName || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
  const typeKey = String(sig.signalType || "Rahul's Ind 2")
    .trim()
    .toUpperCase();
  const sideKey = String(sig.callPut || '').trim().toUpperCase();
  if (Number.isFinite(sig.entryCandleTime) && sig.entryCandleTime > 0) {
    return `${scriptKey}|${typeKey}|${sideKey}|BAR:${sig.entryCandleTime}`;
  }
  const dateKey = String(sig.date || '').trim();
  const timeKey = String(sig.time || '').trim().toUpperCase().replace(/\s+/g, ' ');
  return `${scriptKey}|${typeKey}|${sideKey}|${dateKey}|${timeKey}|${Number(sig.entry).toFixed(2)}`;
}

/**
 * Reconciles a live TICK_BATCH against the current Tips Tab openSignals WITHOUT
 * wiping out rows if a stateless serverless instance returns a partial subset.
 */
export function reconcileTickOpenSignals(
  prevOpen: readonly TradeSignal[],
  signalUpdates: readonly SignalTickUpdate[]
): {
  nextOpen: TradeSignal[];
  hasMismatch: boolean;
} {
  const updateMap = new Map(signalUpdates.map((u) => [u.id, u]));
  const hasMismatch =
    signalUpdates.length !== prevOpen.length ||
    prevOpen.some((s) => !updateMap.has(s.id));

  const nextOpen = prevOpen.map((sig) => {
    const u = updateMap.get(sig.id);
    if (!u) return sig;
    return {
      ...sig,
      liveRate: u.liveRate,
      pnl: u.pnl,
      underlyingLivePrice: u.underlyingLivePrice,
      suggestion: u.suggestion,
      trailingSl: u.trailingSl,
      // Target-1 achievement is sticky once hit on a trade
      t1Hit: sig.t1Hit || u.t1Hit,
      chancePct: u.chancePct,
    };
  });

  return {
    nextOpen: sortTipsSignals(nextOpen.filter(isOpenForTipsTab)),
    hasMismatch,
  };
}

/**
 * Safely merges an incoming server snapshot into existing client state so
 * cold/divergent serverless instances NEVER make open Tips Tab signals vanish
 * and flicker back in. A signal only leaves Tips Tab when it explicitly closes
 * as "SL Hit" or "Tgt -2 Achieve" in incomingOver.
 */
export function mergeOpenSignalsStable(
  prevOpen: readonly TradeSignal[],
  incomingOpen: readonly TradeSignal[],
  incomingOver: readonly TradeSignal[],
  authoritative = false
): TradeSignal[] {
  const closedKeys = new Set<string>();
  const closedIds = new Set<string>();
  for (const c of incomingOver) {
    if (isContractOverResult(c.result)) {
      closedIds.add(c.id);
      closedKeys.add(canonicalSignalKey(c));
    }
  }

  const byKey = new Map<string, TradeSignal>();

  // Start with existing open signals unless explicitly closed (or authoritative full reset)
  if (!authoritative) {
    for (const sig of prevOpen) {
      if (!isOpenForTipsTab(sig)) continue;
      const key = canonicalSignalKey(sig);
      if (closedIds.has(sig.id) || closedKeys.has(key)) continue;
      byKey.set(key, sig);
    }
  }

  // Merge incoming server signals (prefer incoming live prices while preserving sticky pinned/t1Hit)
  for (const sig of incomingOpen) {
    if (!isOpenForTipsTab(sig)) continue;
    const key = canonicalSignalKey(sig);
    if (closedIds.has(sig.id) || closedKeys.has(key)) continue;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, sig);
    } else {
      byKey.set(key, {
        ...existing,
        ...sig,
        // Keep sticky flags across divergent serverless instances unless authoritative
        t1Hit: existing.t1Hit || sig.t1Hit,
        pinned: authoritative ? Boolean(sig.pinned) : Boolean(sig.pinned ?? existing.pinned),
      });
    }
  }

  return sortTipsSignals(Array.from(byKey.values()));
}
