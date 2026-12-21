import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalSignalKey,
  mergeOpenSignalsStable,
  reconcileTickOpenSignals,
} from './signalReconcile.ts';
import type { TradeSignal } from './types.ts';

function makeSig(overrides: Partial<TradeSignal> = {}): TradeSignal {
  return {
    id: 'SIG-NIFTY50-CE-1000',
    date: '20/12/2026',
    time: '10:15:00 AM',
    signalType: "Rahul's Ind 2",
    createdAt: 100000,
    segment: 'INDEX',
    callPut: 'CE',
    scriptId: 'NIFTY50',
    scriptName: 'NIFTY50',
    expDate: '24DEC2026',
    expiryKind: 'WEEKLY',
    isTodayExpiry: false,
    suggestion: 'Hold',
    strikePrice: 25750,
    strikeLabel: '25750 CE',
    lotSize: 65,
    pinned: false,
    entry: 120,
    liveRate: 130,
    pnl: 650,
    target1: 155,
    target2: 185,
    sl: 100,
    initialSl: 100,
    t1Hit: false,
    result: 'OPEN',
    chancePct: 80,
    underlyingEntryPrice: 25700,
    underlyingLivePrice: 25720,
    entryCandleTime: 1700000000,
    entryCandlePrice: 25700,
    optionAtr: 16,
    optionVwapAtEntry: 118,
    checklist: [],
    reasons: [],
    ...overrides,
  };
}

test('canonicalSignalKey matches identical candle breakouts across different random IDs', () => {
  const a = makeSig({ id: 'SIG-A' });
  const b = makeSig({ id: 'SIG-B' });
  assert.equal(canonicalSignalKey(a), canonicalSignalKey(b));
});

test('reconcileTickOpenSignals keeps existing open rows when a cold lambda omits them', () => {
  const s1 = makeSig({ id: 'S1', pinned: true, t1Hit: true, createdAt: 100 });
  const s2 = makeSig({ id: 'S2', entryCandleTime: 1700000300, createdAt: 200 });

  const { nextOpen, hasMismatch } = reconcileTickOpenSignals([s1, s2], [
    {
      id: 'S2',
      liveRate: 145,
      pnl: 1625,
      underlyingLivePrice: 25740,
      suggestion: 'Strong Momentum',
      t1Hit: false,
      chancePct: 84,
    },
  ]);

  assert.equal(hasMismatch, true);
  assert.equal(nextOpen.length, 2);
  assert.equal(nextOpen[0].id, 'S1'); // pinned stays first
  assert.equal(nextOpen[1].liveRate, 145);
});

test('mergeOpenSignalsStable preserves open Tips Tab rows across cold snapshots and drops only SL/T2 closed rows', () => {
  const openKept = makeSig({ id: 'S1', entryCandleTime: 100, pinned: true });
  const openClosed = makeSig({ id: 'S2', entryCandleTime: 200 });
  const newFromServer = makeSig({ id: 'S3', entryCandleTime: 300, createdAt: 200000 });
  const closedT2 = makeSig({
    id: 'S2',
    entryCandleTime: 200,
    result: 'Tgt -2 Achieve',
  });

  // Incoming snapshot came from a lambda missing S1, having S3, and reporting S2 closed as T2
  const merged = mergeOpenSignalsStable(
    [openKept, openClosed],
    [newFromServer],
    [closedT2],
    false
  );

  assert.deepEqual(
    merged.map((s) => s.id),
    ['S1', 'S3']
  );
});

test('mergeOpenSignalsStable keeps legacy Tgt -1 Achieve entries open even if sent in incomingOver', () => {
  const s1 = makeSig({ id: 'S1', entryCandleTime: 100, t1Hit: true });
  const fakeClosedT1 = makeSig({ id: 'S1', entryCandleTime: 100, result: 'Tgt -1 Achieve', t1Hit: true });

  const merged = mergeOpenSignalsStable([s1], [], [fakeClosedT1], false);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, 'S1');
});
