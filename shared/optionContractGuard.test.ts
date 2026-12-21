import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isDdMmmYyyyTradingDay,
  isUtcWeekendOrHoliday,
  rollBackToTradingDay,
} from './marketHolidays';
import { isOptionContractVerified } from './optionContractGuard';
import { mergeOpenSignalsStable } from './signalReconcile';
import { computeExpiryForScript } from '../server/indicators';
import type { ScriptConfig, TradeSignal } from './types';

function makeSilverScript(): ScriptConfig {
  return {
    id: 'SILVERM',
    displayName: 'SILVER MINI',
    yahooSymbol: 'SI=F',
    segment: 'MCX',
    lotSize: 5,
    strikeStep: 1000,
    expiryType: 'MONTHLY',
    expiryWeekday: 5, // Friday — last Fri of Dec 2026 is Dec 25 (Christmas holiday!)
    enabled: true,
    decimals: 0,
  };
}

function makeSignal(overrides: Partial<TradeSignal> = {}): TradeSignal {
  return {
    id: 'SIG-SILVERM-CE-1797841800',
    date: '21/12/2026',
    time: '10:36:00 AM',
    signalType: "Rahul's Ind 2",
    createdAt: 1797841800000,
    segment: 'MCX',
    callPut: 'CE',
    scriptId: 'SILVERM',
    scriptName: 'SILVER MINI',
    expDate: '28DEC2026',
    expiryKind: 'MONTHLY',
    isTodayExpiry: false,
    suggestion: '28DEC2026 • Indicators 100% Aligned',
    strikePrice: 154000,
    strikeLabel: '154000 CE',
    lotSize: 5,
    pinned: false,
    entry: 2860,
    liveRate: 2860,
    pnl: 0,
    target1: 2980,
    target2: 3120,
    sl: 2760,
    initialSl: 2760,
    t1Hit: false,
    result: 'OPEN',
    chancePct: 82,
    underlyingEntryPrice: 153200,
    underlyingLivePrice: 153200,
    entryCandleTime: 1797841800,
    entryCandlePrice: 153200,
    optionAtr: 85,
    optionVwapAtEntry: 2810,
    checklist: [],
    reasons: [],
    ...overrides,
  };
}

test('25DEC2026 (Christmas) is recognized as holiday and never returned as expiry', () => {
  const xmas = new Date(Date.UTC(2026, 11, 25));
  assert.equal(isUtcWeekendOrHoliday(xmas), true);
  assert.equal(isDdMmmYyyyTradingDay('25DEC2026'), false);
  assert.equal(isDdMmmYyyyTradingDay('28DEC2026'), true);
  assert.equal(isDdMmmYyyyTradingDay('29DEC2026'), true);

  const rolled = rollBackToTradingDay(xmas);
  assert.equal(rolled.toISOString().slice(0, 10), '2026-12-24');

  // Even if expiryWeekday is Friday (5), fallback must roll off Christmas 25DEC2026
  const dec21Ist = Date.UTC(2026, 11, 21, 5, 0, 0);
  const res = computeExpiryForScript(makeSilverScript(), dec21Ist, 3);
  assert.notEqual(res.expDate, '25DEC2026');
  assert.equal(res.expDate, '24DEC2026');
});

test('computeExpiryForScript prefers real exchange override expiry (28DEC2026 / 29DEC2026)', () => {
  const dec21Ist = Date.UTC(2026, 11, 21, 5, 0, 0);
  const silverRes = computeExpiryForScript(makeSilverScript(), dec21Ist, 3, {
    overrideExpDate: '28DEC2026',
  });
  assert.equal(silverRes.expDate, '28DEC2026');
  assert.equal(silverRes.daysToExpiry, 7);

  // Rejects holiday override expiry like 25DEC2026
  const holidayOverride = computeExpiryForScript(makeSilverScript(), dec21Ist, 3, {
    overrideExpDate: '25DEC2026',
  });
  assert.notEqual(holidayOverride.expDate, '25DEC2026');
});

test('isOptionContractVerified blocks unverified expiry or missing live option LTP in LIVE_HYBRID', () => {
  assert.equal(
    isOptionContractVerified({
      feedMode: 'LIVE_HYBRID',
      segment: 'MCX',
      officialExpDate: '25DEC2026',
      officialLtp: 2860,
    }).ok,
    false
  );
  assert.equal(
    isOptionContractVerified({
      feedMode: 'LIVE_HYBRID',
      segment: 'MCX',
      officialExpDate: '28DEC2026',
      officialLtp: undefined,
    }).ok,
    false
  );
  assert.equal(
    isOptionContractVerified({
      feedMode: 'LIVE_HYBRID',
      segment: 'MCX',
      officialExpDate: '28DEC2026',
      officialLtp: 2860,
    }).ok,
    true
  );
  assert.equal(
    isOptionContractVerified({
      feedMode: 'ACTIVE_SIMULATOR',
      segment: 'MCX',
      officialExpDate: undefined,
      officialLtp: undefined,
    }).ok,
    true
  );
});

test('Tips Tab open signal never disappears on divergent snapshot and closes only on SL Hit / Tgt -2 Achieve', () => {
  const openSig = makeSignal();
  // Cold serverless instance returns empty open & over lists
  const afterColdSnapshot = mergeOpenSignalsStable([openSig], [], [], false);
  assert.equal(afterColdSnapshot.length, 1);
  assert.equal(afterColdSnapshot[0].id, openSig.id);

  // Legacy Tgt -1 result in incomingOver does NOT remove it from Tips Tab
  const afterT1 = mergeOpenSignalsStable(
    [openSig],
    [],
    [makeSignal({ result: 'Tgt -1 Achieve', t1Hit: true })],
    false
  );
  assert.equal(afterT1.length, 1);

  // Real Tgt -2 Achieve moves it out of Tips Tab
  const afterT2 = mergeOpenSignalsStable(
    [openSig],
    [],
    [makeSignal({ result: 'Tgt -2 Achieve', t1Hit: true })],
    false
  );
  assert.equal(afterT2.length, 0);

  // Real SL Hit moves it out of Tips Tab
  const afterSl = mergeOpenSignalsStable(
    [openSig],
    [],
    [makeSignal({ result: 'SL Hit' })],
    false
  );
  assert.equal(afterSl.length, 0);
});
