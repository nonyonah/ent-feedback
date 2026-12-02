import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scorePulse} from '../src/server/pulse/score';

test('zero demand is finite and inputs are returned', () => {
  const score = scorePulse({uniqueVoters: 0, uniqueCommenters: 0, uniqueLensReporters: 0, last14: 0, prev14: 0});
  assert.equal(score.priority, 0);
  assert.equal(score.momentum, 0.5);
  assert.equal(score.inputs.effort, 2);
});

test('score uses distinct counts, capped momentum and severity over effort', () => {
  const score = scorePulse({uniqueVoters: 4, uniqueCommenters: 2, uniqueLensReporters: 1, last14: 20, prev14: 0, severity: 'blocking', effort: 3});
  assert.equal(score.priority, Math.log1p(7) * 3 * 2 / 3);
  assert.equal(score.segment, 1);
  assert.throws(() => scorePulse({uniqueVoters: NaN, uniqueCommenters: 0, uniqueLensReporters: 0, last14: 0, prev14: 0}));
});
