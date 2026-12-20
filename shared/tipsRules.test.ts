import test from 'node:test';
import assert from 'node:assert/strict';
import { isContractOverResult, isOpenForTipsTab, sortTipsSignals } from './tipsRules.ts';

test('isContractOverResult allows only SL Hit and Tgt -2 Achieve', () => {
  assert.equal(isContractOverResult('SL Hit'), true);
  assert.equal(isContractOverResult('Tgt -2 Achieve'), true);
  assert.equal(isContractOverResult('OPEN'), false);
  assert.equal(isContractOverResult('Tgt -1 Achieve'), false);
});

test('isOpenForTipsTab keeps OPEN and legacy Tgt -1 Achieve entries in Tips Tab', () => {
  assert.equal(isOpenForTipsTab({ result: 'OPEN' }), true);
  assert.equal(isOpenForTipsTab({ result: 'Tgt -1 Achieve' }), true);
  assert.equal(isOpenForTipsTab({ result: 'Tgt -2 Achieve' }), false);
  assert.equal(isOpenForTipsTab({ result: 'SL Hit' }), false);
});

test('sortTipsSignals keeps checked entries strictly above all newer unpinned entries', () => {
  const olderPinned = { id: 'old-pin', pinned: true, createdAt: 1000 };
  const newerUnpinned = { id: 'new-open', pinned: false, createdAt: 9000 };
  const middleUnpinned = { id: 'mid-open', pinned: false, createdAt: 5000 };
  const latestPinned = { id: 'new-pin', pinned: true, createdAt: 2000 };

  const sorted = sortTipsSignals([middleUnpinned, olderPinned, newerUnpinned, latestPinned]);
  assert.deepEqual(
    sorted.map((s) => s.id),
    ['new-pin', 'old-pin', 'new-open', 'mid-open']
  );
});

test('sortTipsSignals places a newly arrived entry after existing checked entries', () => {
  const existing = [
    { id: 'pinned-1', pinned: true, createdAt: 100 },
    { id: 'open-1', pinned: false, createdAt: 200 },
  ];
  const brandNew = { id: 'new-arrival', pinned: false, createdAt: 9999 };
  const sorted = sortTipsSignals([brandNew, ...existing]);
  assert.deepEqual(
    sorted.map((s) => s.id),
    ['pinned-1', 'new-arrival', 'open-1']
  );
});

test('sortTipsSignals treats falsy pinned values as unchecked', () => {
  const list = [
    { id: 'u1', pinned: undefined as unknown as boolean, createdAt: 300 },
    { id: 'p1', pinned: true, createdAt: 100 },
    { id: 'u2', pinned: false, createdAt: 200 },
  ];
  assert.deepEqual(
    sortTipsSignals(list).map((s) => s.id),
    ['p1', 'u1', 'u2']
  );
});
