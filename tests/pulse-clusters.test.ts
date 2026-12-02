import {test} from 'node:test';
import assert from 'node:assert/strict';
import {clusterPulse} from '../src/server/pulse/clusters';

test('clustering is order independent and ignores nonexistent duplicate hints', () => {
  const items = [{id: 'a', category: 'bug', tags: ['login']}, {id: 'b', category: 'bug', tags: ['Login']}, {id: 'c', duplicateIds: ['fake']}];
  assert.deepEqual(clusterPulse(items), clusterPulse([...items].reverse()));
  assert.deepEqual(clusterPulse(items).map(item => item.memberIds), [['a', 'b'], ['c']]);
});

test('Lens and semantic hints join members and overlap preserves ids', () => {
  const items = [{id: 'a', lensFingerprints: ['fp']}, {id: 'b', lensFingerprints: ['fp']}, {id: 'c', duplicateIds: ['b']}];
  const clusters = clusterPulse(items, [{id: 'existing', memberIds: ['b', 'c']}]);
  assert.deepEqual(clusters, [{id: 'existing', memberIds: ['a', 'b', 'c']}]);
  assert.equal(new Set(clusterPulse([{id: 'b'}, {id: 'c'}], clusters).map(item => item.id)).size, 2);
});
