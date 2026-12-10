import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
const require = createRequire(import.meta.url);

const page = `<!doctype html><meta charset="utf-8"><title>Stalled capture</title><style>html,body{margin:0;font:16px system-ui}main{padding:40px}button{padding:12px 20px}</style><main><h1>Checkout</h1><button id="pay">Pay now</button></main><script src="/lens.js"></script>`;

test('a capture that never settles still hands the report back without a screenshot', { timeout: 120000 }, async () => {
  const { chromium } = require(process.env.PLAYWRIGHT_PATH || process.env.HOME + '/.capy/work/analytics-probe/node_modules/playwright');
  const host = await readFile('public/lens.js');
  const server = createServer((req, res) => {
    if (req.url === '/lens.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(host); return; }
    // A renderer that never settles is what a wedged engine looks like.
    if (req.url === '/lens-screenshot.js') {
      res.setHeader('Content-Type', 'text/javascript');
      res.end('window.__entLensScreenshot=function(){return new Promise(function(){});};');
      return;
    }
    res.setHeader('Content-Type', 'text/html'); res.end(page);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const view = await browser.newPage({ viewport: { width: 1000, height: 800 } });
    await view.goto(origin);
    await view.waitForFunction(() => typeof window.__entLens === 'object');
    await view.evaluate(() => {
      window.__outcome = null;
      window.__entLens.configure({ console: false, network: false });
      window.__entLens.start({ onCaptured: capture => { window.__outcome = { captured: true, image: capture.image ?? null, selector: capture.selector }; }, onCancel: () => { window.__outcome = { captured: false }; } });
    });
    await view.locator('#pay').click();
    const started = Date.now();
    await view.waitForFunction(() => window.__outcome !== null, { timeout: 40000 });
    const elapsed = Date.now() - started;
    const outcome = await view.evaluate(() => window.__outcome);
    assert.equal(outcome.captured, true, 'the report is handed back instead of waiting forever');
    assert.equal(outcome.image, null, 'the report carries no screenshot when the render never finished');
    assert.ok(outcome.selector, 'the picked element still reaches the report, got ' + outcome.selector);
    assert.ok(elapsed < 30000, 'it gives up inside the form watchdog, took ' + elapsed + 'ms');
    console.log(JSON.stringify({ elapsed, outcome }));
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
