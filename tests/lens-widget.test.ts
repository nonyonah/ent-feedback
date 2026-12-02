import test from 'node:test';
import assert from 'node:assert/strict';
import { installCollector } from '../src/lens/collector';
import { isLensStart, lensLimits, ring, trimmed, validCapture, type LensCapture } from '../src/lens/protocol';

const capture: LensCapture = {
  pageUrl: 'https://app.example/checkout',
  viewport: { width: 1280, height: 800 },
  userAgent: 'Mozilla/5.0',
  selector: '#pay',
  elementText: 'Pay now',
  elementBox: { x: 10, y: 20, width: 120, height: 40 },
  release: '2026.12.1',
  consoleErrors: ['TypeError: pay is not a function'],
  networkFailures: [{ method: 'POST', path: '/api/checkout', status: 500, durationMs: 812 }],
};

type FakeHost = {
  console: { error: (...args: unknown[]) => void };
  location: { href: string };
  fetch: unknown;
  listeners: Map<string, Set<unknown>>;
  addEventListener: (type: string, handler: unknown) => void;
  removeEventListener: (type: string, handler: unknown) => void;
};

function fakeHost(): FakeHost {
  const listeners = new Map<string, Set<unknown>>();
  return {
    console: { error: () => {} },
    location: { href: 'https://app.example/checkout' },
    fetch: async () => new Response(null, { status: 204 }),
    listeners,
    addEventListener(type, handler) {
      const set = listeners.get(type) ?? new Set();
      set.add(handler);
      listeners.set(type, set);
    },
    removeEventListener(type, handler) {
      listeners.get(type)?.delete(handler);
    },
  };
}

test('a capture is accepted only inside every host cap', () => {
  assert.ok(validCapture(capture));
  assert.equal(validCapture({ ...capture, consoleErrors: Array.from({ length: lensLimits.consoleErrors + 1 }, () => 'boom') }), false);
  assert.equal(validCapture({ ...capture, consoleErrors: ['e'.repeat(lensLimits.errorLength + 1)] }), false);
  assert.equal(validCapture({ ...capture, networkFailures: [{ method: 'GET', path: '/x', status: 500 }] }), false);
  assert.equal(validCapture({ ...capture, viewport: { width: 0, height: 800 } }), false);
  assert.equal(validCapture({ ...capture, selector: 's'.repeat(lensLimits.selector + 1) }), false);
  assert.equal(validCapture({ ...capture, image: 'https://tracker.example/pixel.png' }), false);
  assert.equal(validCapture({ ...capture, image: 'data:image/webp;base64,' + 'a'.repeat(lensLimits.image) }), false);
  assert.equal(validCapture({ ...capture, pageUrl: '' }), false);
  assert.equal(validCapture(null), false);
  assert.equal(validCapture([]), false);
});

test('the widget answers only the lens messages it knows', () => {
  assert.ok(isLensStart({ type: 'ent:lens-start' }));
  assert.equal(isLensStart({ type: 'ent:lens-captured' }), false);
  assert.equal(isLensStart({ type: 'ent:close' }), false);
  assert.equal(isLensStart(null), false);
});

test('buffers keep the newest entries and never grow past their limit', () => {
  const many = Array.from({ length: 30 }, (_, index) => 'error ' + index);
  assert.deepEqual(ring(many, 20), many.slice(10));
  assert.deepEqual(ring([1, 2], 20), [1, 2]);
  assert.equal(trimmed('  hello  ', 3), 'hel');
  assert.equal(trimmed(undefined, 3), '');
});

test('the collector caps both buffers and restores the page when it stops', () => {
  const host = fakeHost();
  const originalError = host.console.error;
  const originalFetch = host.fetch;
  const collector = installCollector(host as never);
  for (let index = 0; index < 25; index++) host.console.error('failure ' + index);
  assert.equal(collector.snapshot().consoleErrors.length, lensLimits.consoleErrors);
  assert.equal(collector.snapshot().consoleErrors.at(-1), 'failure 24');
  collector.teardown();
  assert.equal(host.console.error, originalError, 'console.error is restored');
  assert.equal(host.fetch, originalFetch, 'fetch is restored');
  assert.equal(collector.broken(), true);
});

test('failed requests are recorded without their query string', async () => {
  const host = fakeHost();
  host.fetch = async () => new Response(null, { status: 500 });
  const collector = installCollector(host as never);
  await (host.fetch as typeof fetch)('https://app.example/api/checkout?token=secret', { method: 'post' });
  const { networkFailures } = collector.snapshot();
  assert.equal(networkFailures.length, 1);
  assert.equal(networkFailures[0].method, 'POST');
  assert.equal(networkFailures[0].status, 500);
  assert.equal(typeof networkFailures[0].durationMs, 'number');
  assert.equal(networkFailures[0].path, '/api/checkout');
  assert.equal(JSON.stringify(networkFailures).includes('secret'), false);
});
