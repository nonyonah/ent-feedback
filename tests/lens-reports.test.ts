import test from 'node:test';
import assert from 'node:assert/strict';
import {
  lensCaps,
  lensExpiry,
  lensFingerprint,
  lensNetworkFailures,
  lensPage,
  lensSubmission,
  lensReporterKey,
} from '../src/server/lens/reports';

const base = {
  title: 'Checkout button does nothing',
  description: 'Clicking pay leaves the spinner running.',
  pageUrl: 'https://app.example.com/checkout?token=secret&step=2#payment',
  viewport: { width: 1280, height: 800 },
};

test('Lens reporter keys are workspace scoped and unknown stays unknown', () => {
  const key = lensReporterKey('workspace-a', {guestId:'guest-a'});
  assert.match(key!, /^[a-f0-9]{64}$/);
  assert.equal(key, lensReporterKey('workspace-a', {guestId:'guest-a'}));
  assert.notEqual(key, lensReporterKey('workspace-b', {guestId:'guest-a'}));
  assert.notEqual(key, lensReporterKey('workspace-a', {userId:'guest-a'}));
  assert.equal(lensReporterKey('workspace-a', {}), null);
});

test('lens caps reject an oversized capture before it reaches a column', () => {
  assert.ok(lensSubmission.safeParse(base).success);
  assert.equal(lensSubmission.safeParse({ ...base, elementText: 'x'.repeat(lensCaps.elementText + 1) }).success, false);
  assert.equal(lensSubmission.safeParse({ ...base, release: 'r'.repeat(lensCaps.release + 1) }).success, false);
  assert.equal(lensSubmission.safeParse({ ...base, selector: 's'.repeat(lensCaps.selector + 1) }).success, false);
  assert.equal(lensSubmission.safeParse({ ...base, userAgent: 'u'.repeat(lensCaps.userAgent + 1) }).success, false);
  assert.equal(lensSubmission.safeParse({ ...base, description: 'd'.repeat(lensCaps.description + 1) }).success, false);
  assert.equal(lensSubmission.safeParse({ ...base, consoleErrors: Array.from({ length: lensCaps.consoleErrors + 1 }, () => 'boom') }).success, false);
  assert.equal(lensSubmission.safeParse({ ...base, consoleErrors: ['e'.repeat(lensCaps.consoleMessage + 1)] }).success, false);
  assert.equal(
    lensSubmission.safeParse({
      ...base,
      networkFailures: Array.from({ length: lensCaps.networkFailures + 1 }, () => ({ method: 'GET', path: '/api/x', status: 500, durationMs: 1 })),
    }).success,
    false,
  );
  assert.equal(lensSubmission.safeParse({ ...base, pageUrl: 'javascript:alert(1)' }).success, false);
  assert.equal(lensSubmission.safeParse({ ...base, viewport: { width: 0, height: 800 } }).success, false);
  assert.equal(lensSubmission.safeParse({ ...base, title: 'a' }).success, false);
});

test('the page identity never carries a query string or fragment', () => {
  const page = lensPage('https://app.example.com/boards/7f3c0b3e-1d1a-4a4b-8c8b-2f8f8f8f8f8f?invite=secret#top');
  assert.equal(page.pagePath, '/boards/:id');
  assert.equal(page.pageUrl, 'https://app.example.com/boards/7f3c0b3e-1d1a-4a4b-8c8b-2f8f8f8f8f8f');
  assert.equal(lensPage('https://app.example.com').pagePath, '/');
  assert.equal(lensPage('https://app.example.com/settings//billing/').pagePath, '/settings/billing');
  assert.equal(lensPage('https://app.example.com/items/42/edit').pagePath, '/items/:id/edit');
});

test('failed requests keep their route and status, never their query', () => {
  const failures = lensNetworkFailures([{ method: 'post', path: '/api/checkout?email=person@example.com', status: 500, durationMs: 812 }]);
  assert.deepEqual(failures, [{ method: 'POST', path: '/api/checkout', status: 500, durationMs: 812 }]);
  assert.equal(lensNetworkFailures([{ method: 'GET', path: '/api/orders/9871', status: 0, durationMs: 5 }])[0].path, '/api/orders/:id');
});

test('the fingerprint is stable for one broken screen and distinct across routes', () => {
  const report = {
    pagePath: '/checkout',
    consoleErrors: ['TypeError: Cannot read properties of undefined (reading token 88f2c1aa)'],
    networkFailures: [{ method: 'POST', path: '/api/checkout', status: 500 }],
  };
  const first = lensFingerprint(report);
  assert.equal(first, lensFingerprint(report));
  assert.equal(first.length, 64);
  assert.equal(first, lensFingerprint({ ...report, consoleErrors: ['TypeError: Cannot read properties of undefined (reading token 12ab34cd)'] }));
  assert.notEqual(first, lensFingerprint({ ...report, pagePath: '/boards' }));
  assert.notEqual(first, lensFingerprint({ ...report, networkFailures: [{ method: 'POST', path: '/api/checkout', status: 502 }] }));
  assert.equal(lensFingerprint({ pagePath: '/checkout' }), lensFingerprint({ pagePath: '/checkout', consoleErrors: [] }));
});

test('retention clamps to a sane window', () => {
  const created = new Date('2026-12-01T00:00:00Z');
  assert.equal(lensExpiry(created, 90).toISOString(), '2027-03-01T00:00:00.000Z');
  assert.equal(lensExpiry(created, 0).toISOString(), '2026-12-02T00:00:00.000Z');
  assert.equal(lensExpiry(created, 10_000).toISOString(), '2027-12-01T00:00:00.000Z');
});
