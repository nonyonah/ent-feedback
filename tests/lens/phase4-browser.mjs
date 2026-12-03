import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile, mkdir, readdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
const require = createRequire(import.meta.url);

test('Lens dashboard private replay controls and context', { timeout: 90000 }, async () => {
  const { chromium } = require(process.env.PLAYWRIGHT_PATH || process.env.HOME + '/.capy/work/analytics-probe/node_modules/playwright');
  const events = JSON.parse(await readFile(process.env.HOME + '/.capy/work/lens-phase3/events.json', 'utf8'));
  events.push({ type: 3, timestamp: events[0].timestamp + 1000, data: { source: 1, positions: [{ id: 1, x: 1190, y: 990, timeOffset: 0 }] } });
  events.push({ type: 3, timestamp: events[0].timestamp + 2000, data: { source: 1, positions: [{ id: 1, x: 550, y: 400, timeOffset: 0 }] } });
  events.sort((a, b) => a.timestamp - b.timestamp);
  const report = { id: 'capture', pagePath: '/checkout', viewportW: 1200, viewportH: 1000, selector: 'button', elementText: null, release: 'phase4', browser: 'Chrome', consoleErrors: ['Masked error'], networkFailures: [], consentTechnical: true, createdAt: new Date().toISOString(), expiresAt: new Date().toISOString(), screenshotId: 'shot', elementBox: { x: 100, y: 100, width: 200, height: 50 }, replay: { id: 'replay', durationMs: 30000 }, cursor: { label: 'Fixture visitor', email: 'f***@example.test', color: '#1d4ed8' } };
  const app = await build({ stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {LensContext} from './src/components/feedback/lens-context';createRoot(document.getElementById('app')).render(<LensContext feedbackId="feedback" onOpenRequest={id=>window.opened=id}/>);`, loader: 'tsx', resolveDir: process.cwd() }, bundle: true, write: false, jsx: 'automatic', platform: 'browser', define: { 'process.env.NODE_ENV': '"production"' }, plugins: [{ name: 'fixture', setup(b) {
    b.onResolve({ filter: /^react(?:\/jsx-runtime)?$/, namespace: 'fixture' }, a => ({ path: require.resolve(a.path) }));
    b.onResolve({ filter: /^(next\/(dynamic|image)|@\/(server\/actions\/lens|lib\/features|components\/feedback\/project-provider))$/ }, a => ({ path: a.path, namespace: 'fixture' }));
    b.onLoad({ filter: /.*/, namespace: 'fixture' }, a => ({ loader: 'tsx', contents: a.path === 'next/dynamic' ? `import React from 'react';export default loader=>{const Component=React.lazy(loader);return props=><React.Suspense fallback={null}><Component {...props}/></React.Suspense>}` : a.path === 'next/image' ? `import React from 'react';export default ({unoptimized,...props})=><img {...props}/>` : a.path.includes('features') ? `export const features={lens:true}` : a.path.includes('project-provider') ? `export const useProject=()=>({project:{id:'workspace'}})` : `export const loadLensReportAction=async()=>({ok:true,data:${JSON.stringify(report)}});export const loadSimilarLensReportsAction=async()=>({ok:true,data:{items:[{id:'similar',title:'Similar checkout issue',createdAt:new Date()}]}})` }));
  } }] });
  let css = '';
  for (const file of await readdir('.next/static/css')) if (file.endsWith('.css')) css += await readFile('.next/static/css/' + file, 'utf8');
  let reads = 0;
  const server = createServer((req, res) => {
    if (req.url.startsWith('/api/lens/replay/')) { reads++; res.end(gzipSync(JSON.stringify(events))); }
    else if (req.url === '/api/attachments/shot') { res.setHeader('Content-Type', 'image/svg+xml'); res.end('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1000"><rect width="1200" height="1000" fill="#eee"/></svg>'); }
    else if (req.url === '/app.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(app.outputFiles[0].contents); }
    else if (req.url === '/style.css') { res.setHeader('Content-Type', 'text/css'); res.end(css); }
    else { res.setHeader('Content-Type', 'text/html'); res.end('<meta charset="utf-8"><link rel="stylesheet" href="/style.css"><style>body{font-family:system-ui;margin:0}</style><div id="app" style="max-width:700px;margin:30px auto"></div><script src="/app.js"></script>'); }
  });
  await new Promise(resolve => server.listen(18770, '127.0.0.1', resolve));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 1200 }, reducedMotion: 'reduce' });
    await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copied = text; } } }));
    await page.goto('http://localhost:18770');
    await page.getByAltText('Masked page captured by Lens').waitFor();
    assert.equal(await page.getByLabel('Selected element').count(), 1);
    assert.equal(reads, 0);
    await page.getByRole('button', { name: 'Load private replay', exact: true }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).waitFor();
    assert.equal(reads, 1);
    assert.equal(await page.locator('iframe').getAttribute('sandbox'), 'allow-same-origin');
    assert.equal(await page.getByRole('switch', { name: 'Cursor trail' }).isChecked(), false);
    await page.getByLabel('Replay speed').click();
    await page.getByRole('option', { name: '2×', exact: true }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    const cursor = page.getByText('Fixture visitor · f***@example.test', { exact: true });
    await cursor.waitFor({ state: 'visible' });
    assert.equal(await page.locator('.lens-replay-cursor svg path').getAttribute('fill'), 'currentColor');
    assert.equal(await cursor.evaluate(el => getComputedStyle(el).fontSize), '12px');
    const labelHeight = (await cursor.boundingBox()).height;
    assert.ok(Number(await page.getByRole('slider', { name: 'Replay position' }).getAttribute('aria-valuenow')) > 0);
    await page.getByRole('slider', { name: 'Replay position' }).focus();
    await page.keyboard.press('Home');
    await page.getByRole('button', { name: /Report ·/ }).click();
    assert.ok(Number(await page.getByRole('slider', { name: 'Replay position' }).getAttribute('aria-valuenow')) > 1000);
    await page.getByRole('button', { name: 'Similar checkout issue' }).click();
    assert.equal(await page.evaluate(() => window.opened), 'similar');
    await page.setViewportSize({ width: 600, height: 1000 });
    await page.waitForTimeout(200);
    assert.ok(await page.locator('.lens-replay').evaluate(el => el.getBoundingClientRect().width <= el.parentElement.clientWidth + 1));
    const cursorBounds = await cursor.boundingBox();
    assert.ok(Math.abs(cursorBounds.height - labelHeight) < 1, 'the name pill stays readable when the replay is scaled');
    const replayBounds = await page.locator('.lens-replay').boundingBox();
    assert.ok(cursorBounds.x >= replayBounds.x && cursorBounds.x + cursorBounds.width <= replayBounds.x + replayBounds.width + 1);
    assert.ok(cursorBounds.y >= replayBounds.y && cursorBounds.y + cursorBounds.height <= replayBounds.y + replayBounds.height + 1);
    await page.getByRole('button', { name: 'Full screen', exact: true }).click();
    await page.waitForFunction(() => document.fullscreenElement?.classList.contains('lens-replay-panel'), null, { timeout: 10000 });
    assert.equal(await page.getByRole('button', { name: 'Exit full screen', exact: true }).isVisible(), true);
    assert.ok(await page.locator('.lens-replay').evaluate(el => el.getBoundingClientRect().width) > 0);
    await page.getByRole('button', { name: 'Exit full screen', exact: true }).click();
    await page.waitForFunction(() => !document.fullscreenElement, null, { timeout: 10000 });
    assert.equal(await page.getByRole('button', { name: 'Full screen', exact: true }).isVisible(), true);
    await page.getByRole('switch', { name: 'Cursor trail' }).click();
    assert.equal(await page.locator('.replayer-mouse-tail').count(), 0);
    await page.getByRole('button', { name: 'Copy for agent' }).click();
    const copied = await page.evaluate(() => window.copied);
    for (const excluded of ['Fixture visitor', 'example.test', 'replay', 'screenshot', 'cursor']) assert.equal(copied.includes(excluded), false);
    assert.equal(await page.locator('.replayer-mouse').evaluate(el => getComputedStyle(el).transitionDuration), '0s');
    assert.equal(await page.locator('.lens-replay-cursor').evaluate(el => getComputedStyle(el).transitionDuration), '0s');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    assert.equal(await page.locator('.lens-replay-cursor').evaluate(el => getComputedStyle(el).transitionDuration), '0.1s');
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    assert.equal(await page.locator('.lens-replay-cursor').evaluate(el => getComputedStyle(el).transitionDuration), '0s', 'pause and seek snap without interpolation');
    await page.getByRole('slider', { name: 'Replay position' }).focus();
    await page.keyboard.press('Home');
    for (let step = 0; step < 25; step++) await page.keyboard.press('ArrowRight');
    await cursor.waitFor({ state: 'visible' });
    await page.waitForFunction(() => parseFloat(document.querySelector('.replayer-mouse').style.left) === 550);
    const directory = process.env.HOME + '/.capy/work/lens-phase4';
    await mkdir(directory, { recursive: true });
    await page.screenshot({ path: directory + '/dashboard.png', fullPage: true });
    console.log(JSON.stringify({ privateReads: reads, screenshotOutline: true, controls: true, seek: true, reducedMotion: true, evidence: directory + '/dashboard.png' }));
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
});
