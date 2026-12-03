import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('Pulse UI renders loading, consent, entitlement, admin and member states', () => {
  const result = spawnSync(process.execPath, ['--import', 'tsx', '--test', 'tests/pulse/ui-render.ts'], {
    encoding: 'utf8',
    env: { ...process.env, NODE_OPTIONS: '' },
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});
