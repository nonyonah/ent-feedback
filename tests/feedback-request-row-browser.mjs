import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
const require = createRequire(import.meta.url);

const item = {
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Checkout fails on the pay button',
  author: 'Ada Lovelace',
  avatarUrl: null,
  votes: 12,
  voted: false,
  commentCount: 3,
  comments: [],
  createdAt: '2 days ago',
  status: 'open',
  isSample: false,
  archived: false,
};

test('the request row keeps its actions inside its own surface', { timeout: 90000 }, async () => {
  const { chromium } = require(process.env.PLAYWRIGHT_PATH || process.env.HOME + '/.capy/work/analytics-probe/node_modules/playwright');
  const app = await build({
    stdin: {
      contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {FeedbackRequestRow} from './src/components/feedback/feedback-request-row';createRoot(document.getElementById('app')).render(<ul aria-label="Requests">{[${JSON.stringify(item)},${JSON.stringify({ ...item, id: '22222222-2222-4222-8222-222222222222', title: 'Export feedback as CSV', voted: true })}].map(row=><FeedbackRequestRow key={row.id} item={row} selected={row.id===${JSON.stringify(item.id)}} onOpen={()=>{window.opened=row.id;}}/>)}</ul>);`,
      loader: 'tsx',
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    jsx: 'automatic',
    platform: 'browser',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [{
      name: 'harness',
      setup(b) {
        b.onResolve({ filter: /^react(?:\/jsx-runtime)?$/ }, a => ({ path: require.resolve(a.path) }));
        b.onResolve({ filter: /(?:feedback-provider|components\/ui\/toast)$/ }, a => ({ path: a.path, namespace: 'fixture' }));
        b.onLoad({ filter: /.*/, namespace: 'fixture' }, a => ({
          contents: a.path.endsWith('feedback-provider')
            ? `import React from 'react';export const useFeedback=()=>({trendingIds:new Set(),archiveItem:async(id,archived)=>{window.calls.push(['archive',id,archived]);},deleteItem:async id=>{window.calls.push(['delete',id]);}});`
            : `export const toastManager={add:value=>{window.calls.push(['toast',value.title]);}};`,
        }));
      },
    }],
  });
  const postcss = require('postcss');
  const tailwind = require('@tailwindcss/postcss');
  const css = (await postcss([tailwind()]).process(await readFile('src/app/globals.css', 'utf8'), { from: process.cwd() + '/src/app/globals.css' })).css;
  const server = createServer((req, res) => {
    if (req.url === '/app.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(app.outputFiles[0].contents); return; }
    if (req.url === '/style.css') { res.setHeader('Content-Type', 'text/css'); res.end(css); return; }
    res.setHeader('Content-Type', 'text/html');
    res.end('<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/style.css"><style>html,body{margin:0;background:white}</style><div id="app" style="width:380px;padding:16px"></div><script>window.calls=[]</script><script src="/app.js"></script>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 460, height: 400 } });
    await page.goto(origin);
    const rows = page.locator('ul[aria-label="Requests"] > li');
    assert.equal(await rows.count(), 2, 'one row per request');
    const trigger = page.getByRole('button', { name: 'Actions for Export feedback as CSV' });
    await trigger.waitFor();

    const geometry = await page.evaluate(() => {
      const row = document.querySelector('ul[aria-label="Requests"] > li:nth-child(2)');
      const triggerButton = row.querySelector('button[aria-label^="Actions for"]');
      const contentButton = row.querySelector('button[aria-label^="Open request"]');
      const rowBox = row.getBoundingClientRect();
      const triggerBox = triggerButton.getBoundingClientRect();
      const contentBox = contentButton.getBoundingClientRect();
      return {
        rowLeft: rowBox.left,
        rowRight: rowBox.right,
        rowTop: rowBox.top,
        rowHeight: rowBox.height,
        triggerLeft: triggerBox.left,
        triggerTop: triggerBox.top,
        triggerRight: triggerBox.right,
        triggerWidth: triggerBox.width,
        triggerHeight: triggerBox.height,
        contentLeft: contentBox.left,
        contentTop: contentBox.top,
        rowBackground: getComputedStyle(row).backgroundColor,
        opacity: Number(getComputedStyle(triggerButton).opacity),
      };
    });

    const inset = geometry.rowRight - geometry.triggerRight;
    assert.ok(inset >= 4 && inset <= 8, 'the actions keep a small inset from the row edge, got ' + inset);
    assert.ok(geometry.triggerTop - geometry.rowTop <= 8, 'the actions sit at the top of the row, offset ' + (geometry.triggerTop - geometry.rowTop));
    assert.ok(geometry.triggerLeft >= geometry.contentLeft, 'the actions trail the row content');
    assert.ok(Math.abs(geometry.triggerTop - geometry.contentTop) <= 2, 'the actions line up with the first line, off by ' + (geometry.triggerTop - geometry.contentTop));
    assert.ok(geometry.triggerWidth === geometry.triggerHeight, 'the trigger is square, got ' + geometry.triggerWidth + 'x' + geometry.triggerHeight);
    assert.ok(geometry.triggerTop + geometry.triggerHeight / 2 < geometry.rowTop + geometry.rowHeight / 2, 'the actions sit in the top half of the row');
    assert.equal(geometry.opacity, 0, 'the actions stay quiet until the row is in play');

    await rows.nth(1).hover();
    await page.waitForFunction(() => {
      const row = document.querySelector('ul[aria-label="Requests"] > li:nth-child(2)');
      return Number(getComputedStyle(row.querySelector('button[aria-label^="Actions for"]')).opacity) > 0.9;
    });
    const hovered = await page.evaluate(() => {
      const row = document.querySelector('ul[aria-label="Requests"] > li:nth-child(2)');
      return { background: getComputedStyle(row).backgroundColor, opacity: Number(getComputedStyle(row.querySelector('button[aria-label^="Actions for"]')).opacity) };
    });
    assert.ok(hovered.opacity > 0.9, 'hovering the row reveals the actions');
    assert.notEqual(hovered.background, geometry.rowBackground, 'the row surface lights up with the actions: ' + geometry.rowBackground + ' -> ' + hovered.background);

    await trigger.click();
    await page.getByRole('menuitem', { name: 'Archive' }).waitFor();
    await rows.nth(1).hover({ force: true });
    const opened = await page.evaluate(() => {
      const row = document.querySelector('ul[aria-label="Requests"] > li:nth-child(2)');
      const triggerButton = row.querySelector('button[aria-label^="Actions for"]');
      return { expanded: triggerButton.getAttribute('aria-expanded'), background: getComputedStyle(row).backgroundColor };
    });
    assert.equal(opened.expanded, 'true', 'the trigger reports the open menu');
    assert.notEqual(opened.background, geometry.rowBackground, 'the row stays lit while its menu is open: ' + geometry.rowBackground + ' -> ' + opened.background);
    await page.keyboard.press('Escape');

    const touch = await browser.newPage({ viewport: { width: 460, height: 400 }, hasTouch: true, isMobile: true });
    await touch.goto(origin);
    await touch.getByRole('button', { name: 'Actions for Export feedback as CSV' }).waitFor();
    const coarse = await touch.evaluate(() => {
      const triggerButton = document.querySelector('ul[aria-label="Requests"] > li:nth-child(2) button[aria-label^="Actions for"]');
      return { pointer: matchMedia('(pointer: coarse)').matches, opacity: Number(getComputedStyle(triggerButton).opacity) };
    });
    assert.equal(coarse.pointer, true, 'the fixture reports a coarse pointer');
    assert.ok(coarse.opacity > 0.9, 'touch devices see the actions without hovering');
    await touch.close();
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
