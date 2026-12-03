import test from 'node:test';
import assert from 'node:assert/strict';
import {pulseBudgetAllows, pulseReservation} from '../src/server/pulse/budget';

test('Pulse reserves a conservative UTF-8 input bound and output limit', () => {
  assert.equal(pulseReservation({text:'hi'}), new TextEncoder().encode(JSON.stringify({text:'hi'})).length + 1024 + 2048);
  assert.ok(pulseReservation({text:'你好'}) > pulseReservation({text:'hi'}));
});

test('Pulse cannot reserve beyond the monthly cap', () => {
  assert.equal(pulseBudgetAllows(90000,10000),true);
  assert.equal(pulseBudgetAllows(90000,10001),false);
  assert.equal(pulseBudgetAllows(-1,100),false);
  assert.equal(pulseBudgetAllows(0,NaN),false);
});
