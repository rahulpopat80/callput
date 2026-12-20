import type { TradeSignal } from './types';

export type TgtConfidenceTag = 'High' | 'Mod' | 'Low' | 'Exit';

/**
 * Strict Rahul's Ind 2 profit-potential gate:
 * Only create a suggestion box and Tips Tab entry when the expected profit
 * potential ("TGT Points") is at least 30 points.
 */
export const MIN_IND2_TGT_POINTS = 30;

export interface TgtPointsEstimate {
  expectedPts: number;
  t1Pts: number;
  t2Pts: number;
  riskPts: number;
  remainingPts: number;
  rrRatio: number;
  rrLabel: string;
  confidence: TgtConfidenceTag;
  driver: string;
  logicSummary: string;
}

function roundPts(val: number, segment: TradeSignal['segment']): number {
  if (!Number.isFinite(val)) return 0;
  return segment === 'MCX' ? Math.round(val) : Math.round(val * 10) / 10;
}

function formatPts(val: number, segment: TradeSignal['segment']): string {
  const rounded = roundPts(val, segment);
  const abs =
    segment === 'MCX'
      ? String(Math.round(Math.abs(rounded)))
      : Math.abs(rounded).toFixed(1).replace(/\.0$/, '');
  if (rounded > 0) return `+${abs}`;
  if (rounded < 0) return `-${abs}`;
  return '0';
}

/**
 * Computes a logic-backed expected points estimate ("TGT Points") for a Tips Tab signal
 * right after the Entry column, combining locked R:R geometry, ATR momentum,
 * checklist alignment, conviction %, T1 status, expiry decay, and live suggestion cues.
 */
export function estimateTgtPoints(sig: TradeSignal): TgtPointsEstimate {
  const segment = sig.segment;
  const entry = Number(sig.entry) || 0;
  const live = Number(sig.liveRate) || entry;
  const t1Pts = roundPts(Math.max(0, (Number(sig.target1) || entry) - entry), segment);
  const t2Pts = roundPts(Math.max(t1Pts, (Number(sig.target2) || entry) - entry), segment);
  const riskPts = roundPts(
    Math.max(segment === 'MCX' ? 1 : 0.5, entry - (Number(sig.sl) || entry)),
    segment
  );
  const rrRatio = riskPts > 0 ? Math.round((t2Pts / riskPts) * 10) / 10 : 0;
  const rrLabel = `1:${rrRatio.toFixed(1)}`;
  const atr = Math.max(0, Number(sig.optionAtr) || 0);
  const chance = Math.min(100, Math.max(0, Number(sig.chancePct) || 50));
  const currentMove = live - entry;
  const suggestionText = (sig.suggestion || '').toLowerCase();

  // Checklist pass ratio (defaults to conviction % if checklist is absent)
  const checklist = Array.isArray(sig.checklist) ? sig.checklist : [];
  const passRatio =
    checklist.length > 0
      ? checklist.filter((c) => c.passed).length / checklist.length
      : chance / 100;

  let expectedRaw: number;
  let driver: string;
  let confidence: TgtConfidenceTag;

  const isExit = suggestionText.includes('exit') || suggestionText.includes('reversed');
  const isStrongMom =
    suggestionText.includes('strong momentum') || suggestionText.includes('increase target');
  const isNearRound =
    suggestionText.includes('round level') || suggestionText.includes('decrease target');
  const isPullback =
    suggestionText.includes('pullback') || suggestionText.includes('tighten');
  const isSlHit = sig.result === 'SL Hit';
  const isT2Hit = sig.result === 'Tgt -2 Achieve';

  if (isSlHit) {
    expectedRaw = 0;
    confidence = 'Exit';
    driver = 'SL Hit';
  } else if (isT2Hit) {
    expectedRaw = t2Pts;
    confidence = 'High';
    driver = 'T2 Done';
  } else if (isExit && !sig.t1Hit) {
    expectedRaw = Math.max(0, currentMove);
    confidence = 'Exit';
    driver = 'Reversal Exit';
  } else if (sig.t1Hit) {
    // Target 1 already locked in; bias toward T2 scaled by conviction
    const t1ToT2 = Math.max(0, t2Pts - t1Pts);
    const weight = Math.min(1, Math.max(0.45, 0.4 + (chance / 100) * 0.45 + passRatio * 0.15));
    expectedRaw = t1Pts + t1ToT2 * weight;
    if (isStrongMom) {
      expectedRaw += atr > 0 ? atr * 0.4 : t1ToT2 * 0.2;
      driver = 'T1+Mom';
    } else if (isNearRound) {
      expectedRaw = Math.max(t1Pts, expectedRaw * 0.9);
      driver = 'T1+Res';
    } else {
      driver = 'T1→T2';
    }
    confidence = chance >= 75 ? 'High' : 'Mod';
  } else {
    // Blend between T1 and T2 using conviction % + checklist alignment
    const blend = Math.min(1, Math.max(0, ((chance - 52) / 48) * 0.72 + passRatio * 0.28));
    expectedRaw = t1Pts * 0.65 + (t2Pts - t1Pts * 0.65) * blend;

    if (isStrongMom) {
      const m = suggestionText.match(/\+(\d+(?:\.\d+)?)\s*pts/);
      const extra = m ? Number(m[1]) * 0.5 : atr * 0.35;
      expectedRaw = Math.min(t2Pts + extra, Math.max(expectedRaw, t1Pts) + extra);
      driver = 'Momentum';
    } else if (isNearRound) {
      expectedRaw = Math.min(expectedRaw, t1Pts * 0.88);
      driver = 'Round Res';
    } else if (isPullback) {
      expectedRaw = Math.min(expectedRaw, t1Pts * 0.72);
      driver = 'Pullback';
    } else if (sig.signalType === "Rahul's Ind 1") {
      driver = 'Squeeze';
    } else {
      driver = 'Trend RR';
    }

    // Expiry-day adjustment: theta drag if lagging, slight gamma boost if already leading
    if (sig.isTodayExpiry) {
      if (currentMove > 0 && chance >= 78) {
        expectedRaw *= 1.08;
        driver = `${driver}•Exp`;
      } else if (currentMove <= 0) {
        expectedRaw *= 0.86;
        driver = `${driver}•θ`;
      }
    }

    if (chance >= 78 && !isPullback && !isNearRound) {
      confidence = 'High';
    } else if (chance >= 62 && !isPullback) {
      confidence = 'Mod';
    } else {
      confidence = 'Low';
    }
  }

  // Ensure expected points stays reasonable relative to current unrealized gain if open & winning
  const expectedPts = roundPts(Math.max(0, expectedRaw), segment);
  const remainingPts = roundPts(entry + expectedPts - live, segment);
  const atrText = atr > 0 ? ` • ATR ${roundPts(atr, segment)}` : '';
  const logicSummary = `Est. ${formatPts(expectedPts, segment)} pts (${driver}) | T1 ${formatPts(t1Pts, segment)} / T2 ${formatPts(t2Pts, segment)} | Risk ${roundPts(riskPts, segment)} | R:R ${rrLabel} | Conv ${chance}% (${Math.round(passRatio * 100)}% checks)${atrText}`;

  return {
    expectedPts,
    t1Pts,
    t2Pts,
    riskPts,
    remainingPts,
    rrRatio,
    rrLabel,
    confidence,
    driver,
    logicSummary,
  };
}

/**
 * Returns true ONLY when both the logic-backed TGT Points estimate and
 * Target-2 distance meet or exceed the minimum required profit points.
 */
export function meetsMinProfitPotential(
  sig: TradeSignal,
  minPts: number = MIN_IND2_TGT_POINTS
): boolean {
  const est = estimateTgtPoints(sig);
  return est.expectedPts >= minPts && est.t2Pts >= minPts;
}

export function formatTgtPointsValue(val: number, segment: TradeSignal['segment']): string {
  return formatPts(val, segment);
}
