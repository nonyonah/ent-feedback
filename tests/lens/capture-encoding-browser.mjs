import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
const require = createRequire(import.meta.url);

const page = `<!doctype html><meta charset="utf-8"><title>Encoder fallback</title><style>html,body{margin:0;font:16px system-ui}main{padding:40px}h1{font-size:32px}p{margin-top:16px;max-width:40ch}</style><main><h1>Boards that grow with your feedback</h1><p>A capture has to survive a browser that cannot encode webp.</p></main>`;

test('a browser without a webp encoder still produces a capture', { timeout: 90000 }, async () => {
  const { chromium } = require(process.env.PLAYWRIGHT_PATH || process.env.HOME + '/.capy/work/analytics-probe/node_modules/playwright');
  const script = await readFile('public/lens-screenshot.js');
  const server = createServer((req, res) => {
    if (req.url === '/lens-screenshot.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(script); return; }
    res.setHeader('Content-Type', 'text/html'); res.end(page);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const view = await browser.newPage({ viewport: { width: 1000, height: 800 } });
    await view.goto(origin);
    const result = await view.evaluate(async () => {
      // Safari's canvas has no webp encoder: toDataURL('image/webp') hands back a png.
      const original = HTMLCanvasElement.prototype.toDataURL;
      HTMLCanvasElement.prototype.toDataURL = function (type, quality) {
        if (type === 'image/webp') return original.call(this, 'image/png');
        return original.call(this, type, quality);
      };
      await new Promise((resolve, reject) => { const added = document.createElement('script'); added.src = '/lens-screenshot.js'; added.onload = resolve; added.onerror = () => reject(Error('script failed')); document.head.append(added); });
      const encoderSaysWebp = document.createElement('canvas').toDataURL('image/webp').slice(0, 22);
      const data = await window.__entLensScreenshot([]);
      return { encoderSaysWebp, data: data ? data.slice(0, 22) : null, length: data ? data.length : 0, raw: data };
    });
    assert.ok(result.encoderSaysWebp.startsWith('data:image/png'), 'the fixture emulates a browser without a webp encoder, got ' + result.encoderSaysWebp);
    assert.ok(result.data, 'the capture still returns an image');
    assert.match(result.data, /^data:image\/(?:jpeg|png);/, 'the capture falls back to an encoder the browser has, got ' + result.data);
    const bytes = Buffer.from(result.raw.split(',')[1], 'base64');
    const { width, height, format } = await sharp(bytes).metadata();
    assert.deepEqual({ width, height }, { width: 1000, height: 800 }, 'the fallback keeps the viewport');
    assert.ok(['jpeg', 'png'].includes(String(format)), 'the bytes match the declared type, got ' + format);
    assert.ok(bytes.length < 2_000_000, 'the fallback stays inside the upload budget, was ' + bytes.length);
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
