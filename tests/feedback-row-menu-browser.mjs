import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile, readdir } from 'node:fs/promises';
import { build } from 'esbuild';
const require = createRequire(import.meta.url);

test('the request menu archives, restores and deletes through a confirmation', { timeout: 90000 }, async () => {
  const { chromium } = require(process.env.PLAYWRIGHT_PATH || process.env.HOME + '/.capy/work/analytics-probe/node_modules/playwright');
  const app = await build({
    stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {FeedbackRowMenu} from './src/components/feedback/feedback-row-menu';const item={id:'11111111-1111-4111-8111-111111111111',title:'Checkout fails on the pay button',archived:false};createRoot(document.getElementById('app')).render(<div className="group flex w-[320px] items-stretch gap-0.5 p-2"><span className="flex-1 truncate text-sm">Checkout fails on the pay button</span><FeedbackRowMenu item={item}/></div>);`, loader: 'tsx', resolveDir: process.cwd() },
    bundle: true, write: false, jsx: 'automatic', platform: 'browser', define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [{ name: 'harness', setup(b) {
      b.onResolve({ filter: /^react(?:\/jsx-runtime)?$/ }, a => ({ path: require.resolve(a.path) }));
      b.onResolve({ filter: /(?:feedback-provider|components\/ui\/toast)$/ }, a => ({ path: a.path, namespace: 'fixture' }));
      b.onLoad({ filter: /.*/, namespace: 'fixture' }, a => ({ contents: a.path.endsWith('feedback-provider') ? `import React from 'react';export const useFeedback=()=>({archiveItem:async(id,archived)=>{window.calls.push(['archive',id,archived]);},deleteItem:async id=>{window.calls.push(['delete',id]);}});` : `export const toastManager={add:value=>{window.calls.push(['toast',value.title]);}};` }));
    } }],
  });
  let css = '';
  for (const file of await readdir('.next/static/css')) if (file.endsWith('.css')) css += await readFile('.next/static/css/' + file, 'utf8');
  const server = createServer((req, res) => {
    if (req.url === '/app.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(app.outputFiles[0].contents); return; }
    if (req.url === '/style.css') { res.setHeader('Content-Type', 'text/css'); res.end(css); return; }
    res.setHeader('Content-Type', 'text/html');
    res.end('<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/style.css"><style>html,body{margin:0;background:white}</style><div id="app" style="padding:24px"></div><script>window.calls=[]</script><script src="/app.js"></script>');
  });
  await new Promise(resolve => server.listen(18775, '127.0.0.1', resolve));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 420, height: 400 }, reducedMotion: 'reduce' });
    await page.goto('http://localhost:18775');
    const trigger = page.getByRole('button', { name: 'Actions for Checkout fails on the pay button' });
    await trigger.waitFor();
    await trigger.click();
    await page.getByRole('menuitem', { name: 'Archive' }).click();
    await page.waitForFunction(() => window.calls.some(call => call[0] === 'archive'));
    assert.deepEqual(await page.evaluate(() => window.calls.find(call => call[0] === 'archive')), ['archive', '11111111-1111-4111-8111-111111111111', true]);

    await trigger.click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    assert.ok((await dialog.textContent()).includes('Checkout fails on the pay button'), 'the confirmation names the request');
    assert.equal(await page.evaluate(() => window.calls.some(call => call[0] === 'delete')), false, 'opening the dialog deletes nothing');
    await dialog.getByRole('button', { name: 'Delete request' }).click();
    await page.waitForFunction(() => window.calls.some(call => call[0] === 'delete'));
    assert.deepEqual(await page.evaluate(() => window.calls.find(call => call[0] === 'delete')), ['delete', '11111111-1111-4111-8111-111111111111']);
    await page.waitForFunction(() => window.calls.some(call => call[0] === 'toast' && call[1].includes('deleted')));
    assert.equal(await page.evaluate(() => window.calls.filter(call => call[0] === 'delete').length), 1, 'one press deletes once');

    await trigger.click();
    await page.getByRole('menuitem', { name: 'Archive' }).waitFor();
    assert.equal(await page.getByRole('menuitem').count(), 2, 'the menu offers archive and delete');
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
