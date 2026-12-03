import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
const require = createRequire(import.meta.url);

async function load() {
  const output = await build({
    stdin: { contents: `import {selectionCapture} from './src/server/lens/capture';export {selectionCapture};`, loader: 'tsx', resolveDir: process.cwd() },
    bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external',
    plugins: [{ name: 'boundaries', setup(b) {
      b.onResolve({ filter: /^server-only$/ }, a => ({ path: a.path, namespace: 'fixture' }));
      b.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: '' }));
    } }],
  });
  const mod: { exports: { selectionCapture: (bytes: Uint8Array, input: { box: { x: number; y: number; width: number; height: number } | null; viewportW: number; viewportH: number }) => Promise<Buffer> } } = { exports: {} as never };
  new Function('require', 'module', 'exports', output.outputFiles[0].text)(require, mod, mod.exports);
  return mod.exports.selectionCapture;
}

test('the delivered capture is cropped to the selected element with readable context', async () => {
  const { default: sharp } = await import('sharp');
  const selectionCapture = await load();
  const page = await sharp({ create: { width: 1200, height: 1000, channels: 3, background: '#eeeeee' } }).webp().toBuffer();
  const cropped = await selectionCapture(page, { box: { x: 400, y: 300, width: 200, height: 80 }, viewportW: 1200, viewportH: 1000 });
  const meta = await sharp(cropped).metadata();
  assert.equal(meta.format, 'webp');
  assert.ok(meta.width! < 1200, 'a small selection is cropped, not delivered whole');
  assert.ok(meta.height! < 1000);
  assert.ok(meta.width! > 200 && meta.height! > 80, 'the crop keeps context around the element');
});

test('the crop is clamped to the page edge and skipped when it would cover the page', async () => {
  const { default: sharp } = await import('sharp');
  const selectionCapture = await load();
  const page = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#eeeeee' } }).webp().toBuffer();
  const edge = await selectionCapture(page, { box: { x: 740, y: 560, width: 60, height: 40 }, viewportW: 800, viewportH: 600 });
  const meta = await sharp(edge).metadata();
  assert.ok(meta.width! <= 800 && meta.height! <= 600, 'a selection at the edge stays inside the page');
  assert.ok(meta.width! < 800 || meta.height! < 600, 'the edge selection still crops something');
  const whole = await selectionCapture(page, { box: { x: 0, y: 0, width: 800, height: 600 }, viewportW: 800, viewportH: 600 });
  assert.deepEqual(await sharp(whole).metadata().then(value => ({ width: value.width, height: value.height })), { width: 800, height: 600 });
  const none = await selectionCapture(page, { box: null, viewportW: 800, viewportH: 600 });
  assert.equal(none.equals(Buffer.from(page)), true, 'a report without a box keeps its screenshot');
});

test('a corrupt screenshot falls back to the bytes it was given', async () => {
  const selectionCapture = await load();
  const broken = Buffer.from('not an image');
  const result = await selectionCapture(broken, { box: { x: 10, y: 10, width: 50, height: 50 }, viewportW: 800, viewportH: 600 });
  assert.equal(result.equals(broken), true);
});
