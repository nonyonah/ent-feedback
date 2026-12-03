import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Every module the Pulse tree imports resolves here; an unmocked import fails loudly instead of rendering undefined.
const modules: Record<string, string> = {
  'next/link': `module.exports = ({children, render, ...props}) => render ? require("react").cloneElement(render, props, children) : require("react").createElement("a", props, children);`,
  '@/components/ui/button': `exports.Button = ({children, render, variant, size, ...props}) => render ? require("react").cloneElement(render, props, children) : require("react").createElement("button", props, children);`,
  '@/components/ui/badge': `exports.Badge = ({children, variant, size, ...props}) => require("react").createElement("span", props, children);`,
  '@/components/ui/skeleton': `exports.Skeleton = ({className}) => require("react").createElement("div", {className, "data-skeleton": ""});`,
  '@/components/ui/sidebar': `exports.SidebarTrigger = () => null;`,
  '@/components/ui/switch': `exports.Switch = ({checked, disabled, onCheckedChange}) => require("react").createElement("input", {type: "checkbox", checked, disabled, onChange: () => onCheckedChange(!checked)});`,
  '@/components/ui/tabs': `const React = require("react"), Current = React.createContext("themes");exports.Tabs = ({value, children, className}) => React.createElement(Current.Provider, {value}, React.createElement("div", {className}, children));exports.TabsList = ({children, variant, ...props}) => React.createElement("div", {role: "tablist", ...props}, children);exports.TabsTab = ({children}) => React.createElement("a", {role: "tab", href: "#"}, children);exports.TabsPanel = ({value, children, ...props}) => React.useContext(Current) === value ? React.createElement("div", props, children) : null;`,
  '@/components/ui/popover': `const React = require("react");exports.Popover = ({children}) => React.createElement(React.Fragment, null, children);exports.PopoverTrigger = ({children, render}) => render ? React.cloneElement(render, {}, children) : children;exports.PopoverPopup = ({children, ...props}) => React.createElement("div", props, children);exports.PopoverTitle = ({children, ...props}) => React.createElement("h2", props, children);`,
  '@/components/icons': `exports.CaretDownIcon = () => null;`,
  '@/lib/utils': `exports.cn = (...values) => values.filter(Boolean).join(" ");`,
  '@/server/actions/pulse': `exports.loadPulseAction = exports.savePulseConsentAction = exports.savePulseOverrideAction = exports.triggerPulseDigestAction = () => { throw Error("No actions during render"); };`,
};

async function renderPulse(data: unknown, tab: 'themes' | 'digest' = 'themes', error = '') {
  const source = (await readFile('src/components/feedback/pulse-view.tsx', 'utf8'))
    .replace('React.useState<PulseData | null>(null)', 'React.useState<PulseData | null>(' + JSON.stringify(data) + ')')
    .replace('React.useState<"themes" | "digest">("themes")', 'React.useState<"themes" | "digest">("' + tab + '")')
    .replace('React.useState("")', 'React.useState(' + JSON.stringify(error) + ')');
  const output = await build({
    stdin: { contents: source, loader: 'tsx', resolveDir: process.cwd() },
    bundle: true, write: false, format: 'cjs', platform: 'node', jsx: 'automatic',
    external: ['react', 'react/jsx-runtime'],
    plugins: [{ name: 'ui-boundaries', setup(builder) {
      builder.onResolve({ filter: /^(next\/link|@\/)/ }, args => {
        if (!(args.path in modules)) throw Error('Unmocked UI module ' + args.path);
        return { path: args.path, namespace: 'fixture' };
      });
      builder.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: modules[args.path], loader: 'js' }));
    } }],
  });
  const { createRequire } = await import('node:module');
  const compiled = { exports: {} as { PulseView: React.ComponentType<{ workspaceId: string }> } };
  new Function('require', 'module', 'exports', output.outputFiles[0].text)(createRequire(import.meta.url), compiled, compiled.exports);
  return renderToStaticMarkup(React.createElement(compiled.exports.PulseView, { workspaceId: 'workspace' }));
}

const enabled = { enabled: true, entitled: true, canManage: true, clusters: [{ id: 'cluster', label: 'Checkout', score: 12, inputs: { effort: 2, blocking: 1, momentum: 1.4, uniqueVoters: 3, uniqueCommenters: 1, uniqueLensReporters: 2, demand: 6, severity: 1.5 }, members: [{ id: 'post/1', title: 'Fix checkout', status: 'open' }], evidence: [{ body: 'Checkout fails on mobile', createdAt: '2026-12-01T10:00:00.000Z' }] }], digest: { rendered: '<script>unsafe</script>', status: 'completed', createdAt: '2026-12-02T10:00:00Z', model: 'template' } };

test('Pulse shows loading without running actions during render', async () => {
  assert.match(await renderPulse(null), /Loading Pulse/);
});
test('a load failure shows the error notice with a retry instead of a skeleton', async () => {
  const html = await renderPulse(null, 'themes', 'Pulse could not be loaded.');
  assert.match(html, /role="alert"/);
  assert.match(html, /Pulse could not be loaded\./);
  assert.match(html, /Retry<\/button>/);
  assert.doesNotMatch(html, /Loading Pulse/);
});
test('paid and consent gates hide insights and generation controls', async () => {
  const unpaid = await renderPulse({ ...enabled, entitled: false, clusters: [], digest: null });
  assert.match(unpaid, /Pulse is part of Essentials/);
  assert.doesNotMatch(unpaid, /Generate digest|Regenerate digest|Checkout|Allow Pulse/);
  const off = await renderPulse({ ...enabled, enabled: false, clusters: [], digest: null });
  assert.match(off, /No model call is made while Pulse is off/);
  assert.doesNotMatch(off, /Generate digest|Regenerate digest|Checkout/);
});
test('an enabled workspace without themes shows the empty state', async () => {
  const html = await renderPulse({ ...enabled, clusters: [], digest: null });
  assert.match(html, /No themes yet/);
  assert.doesNotMatch(html, /What customers are hitting/);
});
test('admins see priorities, score inputs, evidence, encoded member links and escaped digest', async () => {
  const html = await renderPulse(enabled);
  assert.match(html, /Save<\/button>/);
  assert.match(html, /Why it scores 12\.0/);
  assert.match(html, /Checkout fails on mobile/);
  assert.match(html, /\/dashboard\?request=post%2F1/);
  assert.match(html, /Regenerate digest/);
});
test('the digest tab escapes stored markup instead of rendering it', async () => {
  const html = await renderPulse(enabled, 'digest');
  assert.match(html, /&lt;script&gt;unsafe&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>/);
});
test('members can read insights but cannot manage consent or priorities', async () => {
  const html = await renderPulse({ ...enabled, canManage: false });
  assert.match(html, /Checkout/);
  assert.match(html, /Checkout fails on mobile/);
  assert.doesNotMatch(html, /Save<\/button>|Regenerate digest|type="checkbox"/);
});
