import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

async function renderPulse(data: unknown) {
  const source = (await readFile('src/components/feedback/pulse-view.tsx', 'utf8')).replace('React.useState<PulseData | null>(null)', 'React.useState<PulseData | null>(' + JSON.stringify(data) + ')');
  const output = await build({
    stdin: { contents: source, loader: 'tsx', resolveDir: process.cwd() },
    bundle: true, write: false, format: 'cjs', platform: 'node', jsx: 'automatic',
    external: ['react', 'react/jsx-runtime'],
    plugins: [{ name: 'ui-boundaries', setup(builder) {
      builder.onResolve({ filter: /^(next\/link|@\/)/ }, args => ({ path: args.path, namespace: 'fixture' }));
      builder.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: args.path === 'next/link'
        ? 'module.exports = ({children, ...props}) => require("react").createElement("a", props, children);'
        : args.path.includes('/button')
          ? 'exports.Button = ({children, render, variant, size, ...props}) => render ? require("react").cloneElement(render, props, children) : require("react").createElement("button", props, children);'
          : args.path.includes('/sidebar') ? 'exports.SidebarTrigger = () => null;'
            : 'exports.loadPulseAction = exports.savePulseConsentAction = exports.savePulseOverrideAction = exports.triggerPulseDigestAction = () => { throw Error("No actions during render"); };', loader: 'js' }));
    } }],
  });
  const { createRequire } = await import('node:module');
  const compiled = { exports: {} as { PulseView: React.ComponentType<{ workspaceId: string }> } };
  new Function('require', 'module', 'exports', output.outputFiles[0].text)(createRequire(import.meta.url), compiled, compiled.exports);
  return renderToStaticMarkup(React.createElement(compiled.exports.PulseView, { workspaceId: 'workspace' }));
}

const enabled = { enabled: true, entitled: true, canManage: true, clusters: [{ id: 'cluster', label: 'Checkout', score: 12, inputs: { effort: 2, blocking: 1 }, members: [{ id: 'post/1', title: 'Fix checkout' }] }], digest: { rendered: '<script>unsafe</script>', status: 'complete', createdAt: '2026-12-02T10:00:00Z' } };

test('Pulse shows loading without running actions during render', async () => {
  assert.match(await renderPulse(null), /Loading Pulse/);
});
test('paid and consent gates hide insights and generation controls', async () => {
  const unpaid = await renderPulse({ ...enabled, entitled: false });
  assert.match(unpaid, /requires a paid plan/);
  assert.doesNotMatch(unpaid, /Generate digest|Checkout|Allow Pulse/);
  const off = await renderPulse({ ...enabled, enabled: false });
  assert.match(off, /No model calls are made while Pulse is off/);
  assert.doesNotMatch(off, /Generate digest|Checkout/);
});
test('admins see priorities, score inputs, encoded member links and escaped digest', async () => {
  const html = await renderPulse(enabled);
  assert.match(html, /Save priorities/);
  assert.match(html, /Score breakdown/);
  assert.match(html, /\/dashboard\?request=post%2F1/);
  assert.match(html, /&lt;script&gt;unsafe&lt;\/script&gt;/);
  assert.match(html, /Generate digest/);
});
test('members can read insights but cannot manage consent or priorities', async () => {
  const html = await renderPulse({ ...enabled, canManage: false });
  assert.match(html, /Fix checkout/);
  assert.doesNotMatch(html, /Save priorities|Generate digest|type="checkbox"/);
});
