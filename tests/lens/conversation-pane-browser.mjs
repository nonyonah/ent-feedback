import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile, mkdir, readdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
const require = createRequire(import.meta.url);

test('Lens capture stays inside the conversation pane at narrow widths', { timeout: 90000 }, async () => {
  const { chromium } = require(process.env.PLAYWRIGHT_PATH || process.env.HOME + '/.capy/work/analytics-probe/node_modules/playwright');
  const report = {
    id: 'capture',
    pagePath: '/workspaces/acme-corporation/boards/product/items/0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0',
    viewportW: 1200,
    viewportH: 1000,
    selector: 'main > div.flex.flex-col.gap-2 > button[data-testid="checkout-pay-now-button"]',
    elementText: 'Pay now with the card ending in 4242 and confirm the order',
    release: '2026-12-03.1',
    browser: 'Chrome 141 on macOS',
    consoleErrors: ['TypeError: Cannot read properties of undefined (reading "succeeded") at checkout-submit-handler.ts:412:19'],
    networkFailures: [{ method: 'POST', path: '/api/workspaces/acme-corporation/checkout/sessions/0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0/confirm', status: 500, durationMs: 1200 }],
    consentTechnical: true,
    createdAt: new Date().toISOString(),
    expiresAt: new Date().toISOString(),
    screenshotId: null,
    elementBox: { x: 100, y: 100, width: 200, height: 50 },
    replay: { id: 'replay', durationMs: 30000 },
    cursor: { label: 'Fixture visitor with a long display name', email: 'fixture.visitor@example.test', color: '#1d4ed8' },
  };
  const events = [{ type: 4, timestamp: 1000, data: { href: 'about:blank', width: 1200, height: 1000 } }, { type: 2, timestamp: 1000, data: { node: { type: 0, id: 1, childNodes: [] }, initialOffset: { top: 0, left: 0 } } }, { type: 3, timestamp: 1030, data: { source: 5, id: 1, text: 'Pay now', isChecked: false } }, { type: 5, timestamp: 10600, data: { tag: 'ent:report', payload: {} } }];
  const app = await build({
    stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {LensContext} from './src/components/feedback/lens-context';createRoot(document.getElementById('app')).render(<LensContext feedbackId="feedback"/>);`, loader: 'tsx', resolveDir: process.cwd() },
    bundle: true, write: false, jsx: 'automatic', platform: 'browser', define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [{ name: 'fixture', setup(b) {
      b.onResolve({ filter: /^react(?:\/jsx-runtime)?$/, namespace: 'fixture' }, a => ({ path: require.resolve(a.path) }));
      b.onResolve({ filter: /^(next\/(dynamic|image)|@\/(server\/actions\/lens|lib\/features|components\/feedback\/project-provider))$/ }, a => ({ path: a.path, namespace: 'fixture' }));
      b.onLoad({ filter: /.*/, namespace: 'fixture' }, a => ({ loader: 'tsx', contents: a.path === 'next/dynamic' ? `import React from 'react';export default loader=>{const Component=React.lazy(loader);return props=><React.Suspense fallback={null}><Component {...props}/></React.Suspense>}` : a.path === 'next/image' ? `import React from 'react';export default ({unoptimized,...props})=><img {...props}/>` : a.path.includes('features') ? `export const features={lens:true}` : a.path.includes('project-provider') ? `export const useProject=()=>({project:{id:'workspace',name:'Acme work'}})` : `export const loadLensReportAction=async()=>({ok:true,data:${JSON.stringify(report)}});export const loadSimilarLensReportsAction=async()=>({ok:true,data:{items:[{id:'similar',title:'Checkout confirm fails when the card expires mid-session',createdAt:new Date()}]}})` }));
    } }],
  });
  let css = '';
  for (const file of await readdir('.next/static/css')) if (file.endsWith('.css')) css += await readFile('.next/static/css/' + file, 'utf8');
  const server = createServer((req, res) => {
    if (req.url.startsWith('/api/lens/replay/')) { res.end(gzipSync(JSON.stringify(events))); return; }
    if (req.url === '/app.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(app.outputFiles[0].contents); return; }
    if (req.url === '/style.css') { res.setHeader('Content-Type', 'text/css'); res.end(css); return; }
    res.setHeader('Content-Type', 'text/html');
    res.end('<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/style.css"><style>body{font-family:system-ui;margin:0}#pane{width:320px;margin:24px auto}</style><div id="pane"><div id="app"></div></div><script src="/app.js"></script>');
  });
  await new Promise(resolve => server.listen(18771, '127.0.0.1', resolve));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 380, height: 1000 }, reducedMotion: 'reduce' });
    await page.goto('http://localhost:18771');
    const card = page.getByRole('region', { name: 'Lens context' });
    await card.getByRole('button', { name: 'Load private replay', exact: true }).waitFor();
    await card.getByRole('button', { name: 'Load private replay', exact: true }).click();
    await card.getByRole('button', { name: 'Play', exact: true }).waitFor({ timeout: 30000 });
    // A row that clips its own text or sits inside a clipping/scrolling ancestor cannot leak.
    const overflow = await page.evaluate(() => {
      const root = document.querySelector('[aria-label="Lens context"]');
      if (!root) return [{ tag: 'missing', width: 0, client: 0 }];
      const clips = el => /hidden|clip/.test(getComputedStyle(el).overflowX);
      const held = el => { for (let parent = el.parentElement; parent; parent = parent.parentElement) if (/hidden|clip|auto|scroll/.test(getComputedStyle(parent).overflowX)) return true; return false; };
      const found = [];
      const check = el => {
        // Text is what leaks; icon glyphs bleed a few px past their own box on purpose.
        // The card and pane scroll checks below still catch any layout overflow.
        if ((el.textContent ?? '').trim() && el.scrollWidth > el.clientWidth + 1 && !clips(el) && !held(el)) found.push({ tag: el.tagName.toLowerCase(), text: (el.textContent ?? '').slice(0, 60), width: el.scrollWidth, client: el.clientWidth, markup: el.outerHTML.slice(0, 180) });
        for (const child of el.children) check(child);
      };
      check(root);
      if (root.scrollWidth > root.clientWidth + 1) found.push({ tag: 'card', text: '', width: root.scrollWidth, client: root.clientWidth });
      const pane = document.getElementById('pane');
      if (pane && pane.scrollWidth > pane.clientWidth + 1) found.push({ tag: 'pane', text: '', width: pane.scrollWidth, client: pane.clientWidth });
      return found;
    });
    assert.deepEqual(overflow, [], 'nothing inside the capture card may spill past its box');
    const paneWidth = await page.locator('#pane').evaluate(el => el.getBoundingClientRect().width);
    assert.equal(Math.round(paneWidth), 320);
    const directory = process.env.HOME + '/.capy/work/lens-conversation-pane';
    await mkdir(directory, { recursive: true });
    await page.screenshot({ path: directory + '/pane.png', fullPage: true });
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
