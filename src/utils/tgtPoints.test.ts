import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateTgtPoints, formatTgtPointsValue } from './tgtPoints';
import type { TradeSignal } from '../../shared/types';

function makeSignal(overrides: Partial<TradeSignal> = {}): TradeSignal {
  return {
    id: 'SIG-TEST-1',
    date: '20/12/2026',
    time: '10:15:00 AM',
    signalType: "Rahul's Ind 2",
    createdAt: Date.now(),
    segment: 'INDEX',
    callPut: 'CE',
    scriptId: 'NIFTY50',
    scriptName: 'NIFTY50',
    expDate: '24DEC2026',
    expiryKind: 'WEEKLY',
    isTodayExpiry: false,
    suggestion: '24DEC2026 • Indicators 100% Aligned',
    strikePrice: 25750,
    strikeLabel: '25750 CE',
    lotSize: 65,
    pinned: false,
    entry: 120,
    liveRate: 126,
    pnl: 390,
    target1: 150,
    target2: 180,
    sl: 100,
    initialSl: 100,
    t1Hit: false,
    result: 'OPEN',
    chancePct: 84,
    underlyingEntryPrice: 25750,
    underlyingLivePrice: 25770,
    entryCandleTime: 1700000000,
    entryCandlePrice: 25750,
    optionAtr: 15,
    optionVwapAtEntry: 118,
    checklist: [
      { label: 'Trend', labelGu: 'Trend', passed: true, detail: 'OK' },
      { label: 'Momentum', labelGu: 'Momentum', passed: true, detail: 'OK' },
      { label: 'Opt VWAP', labelGu: 'Opt VWAP', passed: true, detail: 'OK' },
      { label: 'Room', labelGu: 'Room', passed: true, detail: 'OK' },
    ],
    reasons: [],
    ...overrides,
  };
}

test('estimateTgtPoints computes realistic High-conviction estimate between T1 and T2', () => {
  const est = estimateTgtPoints(makeSignal());
  assert.equal(est.t1Pts, 30);
  assert.equal(est.t2Pts, 60);
  assert.equal(est.riskPts, 20);
  assert.equal(est.rrLabel, '1:3.0');
  assert.equal(est.confidence, 'High');
  assert.ok(est.expectedPts >= 30 && est.expectedPts <= 60, `got ${est.expectedPts}`);
  assert.match(est.logicSummary, /R:R 1:3\.0/);
});

test('estimateTgtPoints raises floor above T1 once Target 1 is hit', () => {
  const est = estimateTgtPoints(
    makeSignal({ t1Hit: true, liveRate: 156, suggestion: 'Tgt-1 Hit • Hold for Target-2 (₹180)' })
  );
  assert.ok(est.expectedPts > 30 && est.expectedPts <= 60);
  assert.equal(est.driver, 'T1→T2');
});

test('estimateTgtPoints drops to Exit/conservative on reversal exit cue', () => {
  const est = estimateTgtPoints(
    makeSignal({ liveRate: 112, suggestion: 'Exit (VWAP & SuperTrend Reversed)', chancePct: 40 })
  );
  assert.equal(est.confidence, 'Exit');
  assert.equal(est.expectedPts, 0);
  assert.equal(est.driver, 'Reversal Exit');
});

test('estimateTgtPoints caps conservatively near round level resistance', () => {
  const est = estimateTgtPoints(
    makeSignal({ suggestion: 'Near 25800 Round Level • Decrease Target (-6 pts)' })
  );
  assert.equal(est.driver, 'Round Res');
  assert.ok(est.expectedPts <= 30);
});

test('estimateTgtPoints formats MCX points as integers', () => {
  const est = estimateTgtPoints(
    makeSignal({
      segment: 'MCX',
      entry: 2223,
      liveRate: 2260,
      target1: 2345,
      target2: 2426,
      sl: 2142,
      optionAtr: 55,
    })
  );
  assert.equal(Number.isInteger(est.expectedPts), true);
  assert.match(formatTgtPointsValue(est.expectedPts, 'MCX'), /^\+\d+$/);
});
