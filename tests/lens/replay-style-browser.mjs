import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile, mkdir } from 'node:fs/promises';
const require = createRequire(import.meta.url);

const page = `<!doctype html><meta charset="utf-8"><style>
  :root{--ink:oklch(0.21 0.01 250);--paper:oklch(0.98 0.005 250);--brand:oklch(0.62 0.19 259.8)}
  body{margin:0;font:16px system-ui;background:var(--paper);color:var(--ink)}
  .card{margin:24px;padding:20px;border-radius:12px;background:oklch(1 0 0);border:1px solid oklch(0.9 0.01 250)}
  .pill{display:inline-flex;gap:6px;padding:6px 12px;border-radius:999px;background:var(--brand);color:oklch(0.99 0 0);font-size:13px}
  .row{display:flex;gap:12px;align-items:center}
</style><div class="card"><div class="row"><span class="pill" id="pill">In progress</span><strong>Checkout</strong></div>
<p class="note">The payment button does not respond.</p></div>
<script src="/lens-replay.js"></script><script>window.__entLensReplay.start([])</script>`;

test('a recorded replay keeps the theme colours it was styled with', { timeout: 90000 }, async () => {
  const { chromium } = require(process.env.PLAYWRIGHT_PATH || process.env.HOME + '/.capy/work/analytics-probe/node_modules/playwright');
  const lens = await readFile('public/lens-replay.js');
  const server = createServer((req, res) => {
    if (req.url === '/lens-replay.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(lens); return; }
    res.setHeader('Content-Type', 'text/html');
    res.end(page);
  });
  await new Promise(resolve => server.listen(18773, '127.0.0.1', resolve));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const source = await browser.newPage({ viewport: { width: 900, height: 700 } });
    await source.goto('http://localhost:18773/');
    await source.waitForTimeout(1200);
    const snapshot = await source.evaluate(() => window.__entLensReplay.snapshot());
    assert.ok(snapshot, 'the recorder produced events');
    const stored = JSON.stringify(snapshot.events);
    assert.equal(/url\(/i.test(stored), false, 'no stylesheet channel reaches the network');
    assert.equal(stored.includes('<style'), false, 'style elements are not carried verbatim');
    const styles = [];
    const walk = node => {
      if (!node || typeof node !== 'object') return;
      if (node.attributes && typeof node.attributes.style === 'string') styles.push(node.attributes.style);
      for (const value of Object.values(node)) walk(value);
    };
    walk(snapshot.events);
    const coloured = styles.filter(style => /background-color:(?:oklch|oklab|color)\(/i.test(style));
    assert.ok(coloured.length > 0, 'an oklch theme colour survives scrubbing');
    const inked = styles.filter(style => /(?:^|;)color:(?:oklch|oklab|color)\(/i.test(style));
    assert.ok(inked.length > 0, 'text colour survives scrubbing');

    // The replay paints from these attributes alone: no stylesheet, no class names.
    const rebuilt = await browser.newPage({ viewport: { width: 960, height: 760 } });
    const markup = await rebuilt.evaluate(events => {
      const snapshot = events.find(event => event.type === 2);
      const build = node => {
        const tag = node.tagName ?? 'div';
        const style = node.attributes?.style ? ` style="${node.attributes.style}"` : '';
        const children = (node.childNodes ?? []).map(child => child.type === 3 ? (child.textContent ?? '') : build(child)).join('');
        return `<${tag}${style}>${children}</${tag}>`;
      };
      return build(snapshot.data.node);
    }, snapshot.events);
    await rebuilt.setContent(`<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:white}</style>${markup}`);
    // Ids and classes are not carried, which is the point: the paint comes from the style attribute.
    const background = await rebuilt.getByText('In progress', { exact: true }).evaluate(el => getComputedStyle(el).backgroundColor);
    assert.match(background, /^(?:oklch|oklab|color|rgba?)\(/i, 'the replayed pill paints its token colour');
    assert.notEqual(background, 'rgba(0, 0, 0, 0)', 'the replayed pill is not transparent');
    const directory = process.env.HOME + '/.capy/work/lens-replay-style';
    await mkdir(directory, { recursive: true });
    await rebuilt.screenshot({ path: directory + '/replay.png' });
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
