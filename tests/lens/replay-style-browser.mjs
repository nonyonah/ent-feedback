import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile, mkdir } from 'node:fs/promises';
const require = createRequire(import.meta.url);

const page = `<!doctype html><meta charset="utf-8"><style>
  :root{--ink:oklch(0.21 0.01 250);--paper:oklch(0.98 0.005 250);--brand:oklch(0.62 0.19 259.8)}
  html,body{margin:0;font:16px/1.5 system-ui;background:var(--paper);color:var(--ink)}
  .card{position:relative;margin:24px;padding:20px;border-radius:12px;background:oklch(1 0 0);border:1px solid oklch(0.9 0.01 250);max-width:520px}
  .row{display:flex;gap:12px;align-items:center;justify-content:space-between}
  .pill{display:inline-flex;gap:6px;padding:6px 12px;border-radius:999px;background:var(--brand);color:oklch(0.99 0 0);font-size:13px;font-weight:600}
  .badge{position:absolute;top:-8px;right:-8px;padding:2px 8px;border-radius:999px;background:oklch(0.94 0.05 90);font-size:11px;font-weight:700}
  .grid{display:grid;grid-template-columns:1fr auto;gap:8px 16px;margin-top:16px;min-width:0}
  .note{margin:0;overflow-wrap:break-word}
  .total{font-weight:600;text-align:right;white-space:nowrap}
</style>
<div class="card"><span class="badge">Draft</span>
  <div class="row"><span class="pill">In progress</span><strong>Checkout</strong></div>
  <div class="grid"><p class="note">The payment button does not respond.</p><span class="total">42.00</span>
  <p class="note">Refund never arrived</p><span class="total">18.50</span></div>
</div>
<script src="/lens-replay.js"></script><script>window.__entLensReplay.start([])</script>`;

const boxes = async (target, texts) => target.evaluate(labels => {
  const result = {};
  for (const label of labels) {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
    for (let node = walker.currentNode; node; node = walker.nextNode()) {
      if (node.children.length === 0 && (node.textContent || '').trim() === label) {
        const box = node.getBoundingClientRect();
        result[label] = [Math.round(box.left), Math.round(box.top), Math.round(box.width), Math.round(box.height)];
        break;
      }
    }
  }
  return result;
}, texts);

const labels = ['In progress', 'Checkout', 'Draft', 'The payment button does not respond.', '42.00', 'Refund never arrived', '18.50'];

test('a recorded replay keeps the theme colours and the layout it was recorded in', { timeout: 90000 }, async () => {
  const { chromium } = require(process.env.PLAYWRIGHT_PATH || process.env.HOME + '/.capy/work/analytics-probe/node_modules/playwright');
  const lens = await readFile('public/lens-replay.js');
  const server = createServer((req, res) => {
    if (req.url === '/lens-replay.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(lens); return; }
    res.setHeader('Content-Type', 'text/html');
    res.end(page);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const source = await browser.newPage({ viewport: { width: 900, height: 700 } });
    await source.goto(origin);
    await source.waitForTimeout(1200);
    const snapshot = await source.evaluate(() => window.__entLensReplay.snapshot());
    assert.ok(snapshot, 'the recorder produced events');
    const stored = JSON.stringify(snapshot.events);
    assert.equal(/url\(/i.test(stored), false, 'no stylesheet channel reaches the network');
    assert.equal(stored.includes('<style'), false, 'style elements are not carried verbatim');
    assert.ok(stored.length < 3_000_000, 'a small page stays well inside the replay budget, was ' + stored.length);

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
    const positioned = styles.filter(style => /position:absolute/.test(style) && /top:-?\d/.test(style));
    assert.ok(positioned.length > 0, 'an absolutely positioned badge keeps its offsets');

    const sourceBoxes = await boxes(source, labels);
    assert.equal(Object.keys(sourceBoxes).length, labels.length, 'the fixture renders every label');

    // The replay paints from these attributes alone: no stylesheet, no class names.
    const rebuilt = await browser.newPage({ viewport: { width: 900, height: 700 } });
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

    const background = await rebuilt.getByText('In progress', { exact: true }).evaluate(el => getComputedStyle(el).backgroundColor);
    assert.match(background, /^(?:oklch|oklab|color|rgba?)\(/i, 'the replayed pill paints its token colour');
    assert.notEqual(background, 'rgba(0, 0, 0, 0)', 'the replayed pill is not transparent');

    const replayBoxes = await boxes(rebuilt, labels);
    const drifted = labels.filter(label => {
      const sourceBox = sourceBoxes[label];
      const replayBox = replayBoxes[label];
      if (!replayBox) return true;
      return sourceBox.some((value, index) => Math.abs(value - replayBox[index]) > 2);
    });
    assert.deepEqual(drifted, [], 'every recorded box lands where the page put it: ' + drifted.map(label => label + ' ' + sourceBoxes[label] + ' -> ' + replayBoxes[label]).join(', '));

    const directory = process.env.HOME + '/.capy/work/lens-replay-style';
    await mkdir(directory, { recursive: true });
    await rebuilt.screenshot({ path: directory + '/replay.png' });
    console.log(JSON.stringify({ boxes: replayBoxes, styleBytes: stored.length }));
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
