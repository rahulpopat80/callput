import test from 'node:test';
import assert from 'node:assert/strict';
import { buildChartPath, parseAppRoute, tabToRoutePath } from './routes';

test('parseAppRoute maps core page routes cleanly', () => {
  assert.equal(parseAppRoute('/').view, 'HOME');
  assert.equal(parseAppRoute('/home').view, 'HOME');
  assert.equal(parseAppRoute('/tips').tab, 'NOTIFICATION');
  assert.equal(parseAppRoute('/over').tab, 'CONTRACT_OVER');
  assert.equal(parseAppRoute('/daily').tab, 'DAILY_POSITION');
  assert.equal(parseAppRoute('/msgs').tab, 'MASSAGES');
  assert.equal(parseAppRoute('/settings').view, 'SETTINGS');
  assert.equal(parseAppRoute('/change-password').view, 'CHANGE_PASSWORD');
});

test('parseAppRoute decodes chart paths and signal queries', () => {
  const p1 = parseAppRoute('/chart/NIFTY50');
  assert.equal(p1.view, 'CHART');
  assert.equal(p1.chartScriptId, 'NIFTY50');
  assert.equal(p1.chartSignalId, null);

  const p2 = parseAppRoute('/chart/SILVERM', '?signal=SIG-123');
  assert.equal(p2.view, 'CHART');
  assert.equal(p2.chartScriptId, 'SILVERM');
  assert.equal(p2.chartSignalId, 'SIG-123');
});

test('parseAppRoute falls back to HOME for unknown routes', () => {
  const p = parseAppRoute('/something-unknown');
  assert.equal(p.view, 'HOME');
  assert.equal(p.path, '/home');
});

test('route builders produce canonical paths', () => {
  assert.equal(tabToRoutePath('NOTIFICATION'), '/tips');
  assert.equal(tabToRoutePath('CONTRACT_OVER'), '/over');
  assert.equal(tabToRoutePath('DAILY_POSITION'), '/daily');
  assert.equal(tabToRoutePath('MASSAGES'), '/msgs');
  assert.equal(buildChartPath('GOLDM', 'SIG-9'), '/chart/GOLDM?signal=SIG-9');
  assert.equal(buildChartPath('NIFTY50'), '/chart/NIFTY50');
});
