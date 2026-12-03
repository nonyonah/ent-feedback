import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('Pulse UI renders loading, consent, entitlement, empty, admin and member states', () => {
  // Drop the runner's context so the child reports its own exit code instead of masking failures.
  const env: NodeJS.ProcessEnv = { ...process.env, NODE_OPTIONS: '' };
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, ['--import', 'tsx', '--test', 'tests/pulse/ui-render.ts'], { encoding: 'utf8', env });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});
