import type { SignalResult, TradeSignal } from './types';

/**
 * Strict CONTRACT OVER rule:
 * An entry moves from the Tips Tab into CONTRACT OVER ONLY when
 * Stop Loss is triggered ("SL Hit") OR Target-2 is achieved ("Tgt -2 Achieve").
 * Target-1 ("t1Hit" / legacy "Tgt -1 Achieve") stays in the Tips Tab.
 */
export function isContractOverResult(result: SignalResult): boolean {
  return result === 'SL Hit' || result === 'Tgt -2 Achieve';
}

export function isOpenForTipsTab(sig: Pick<TradeSignal, 'result'>): boolean {
  return !isContractOverResult(sig.result);
}

/**
 * Strict Tips Tab ordering rule:
 * 1. Checked / pinned entries ALWAYS stay at the very top (newest pinned first).
 * 2. All unchecked / new entries appear strictly AFTER checked entries (newest first).
 */
export function sortTipsSignals<T extends Pick<TradeSignal, 'pinned' | 'createdAt'>>(
  signals: readonly T[]
): T[] {
  return [...signals].sort((a, b) => {
    const aPinned = Boolean(a.pinned);
    const bPinned = Boolean(b.pinned);
    if (aPinned !== bPinned) return aPinned ? -1 : 1;
    return b.createdAt - a.createdAt;
  });
}
