import test from 'node:test';
import assert from 'node:assert/strict';
import { getTradingSessionStatus, isAllSignalsWindowOpen } from './marketHours.ts';

function istMs(isoLocal: string): number {
  return Date.parse(`${isoLocal}+05:30`);
}

test('blocks weekend for Rahul Ind 1, Ind 2, and all engines', () => {
  const res = isAllSignalsWindowOpen(istMs('2026-12-20T11:00:00')); // Sunday
  assert.equal(res.allowed, false);
  assert.match(res.reason || '', /Ind 1.*Ind 2.*other/i);
});

test('blocks trading holiday for all engines', () => {
  const res = isAllSignalsWindowOpen(istMs('2026-12-25T11:00:00')); // Christmas
  assert.equal(res.allowed, false);
  assert.match(res.reason || '', /Christmas/);
  assert.match(res.reason || '', /Ind 1.*Ind 2.*other/i);
});

test('enforces strict 09:00 AM - 11:30 PM IST weekday window', () => {
  assert.equal(isAllSignalsWindowOpen(istMs('2026-12-21T08:59:00')).allowed, false);
  assert.equal(isAllSignalsWindowOpen(istMs('2026-12-21T09:00:00')).allowed, true);
  assert.equal(isAllSignalsWindowOpen(istMs('2026-12-21T23:30:00')).allowed, true);
  assert.equal(isAllSignalsWindowOpen(istMs('2026-12-21T23:31:00')).allowed, false);
});

test('getTradingSessionStatus exposes unified window label and reason', () => {
  const st = getTradingSessionStatus(istMs('2026-12-20T12:00:00'));
  assert.equal(st.isWeekend, true);
  assert.equal(st.isInd2WindowOpen, false);
  assert.equal(st.ind2WindowLabel, '09:00 AM – 11:30 PM IST');
  assert.match(st.ind2BlockReason || '', /Ind 1/);
});
