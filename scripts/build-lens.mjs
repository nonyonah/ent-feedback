// Bundles the Lens host module into the one file the widget loads from a
// customer site. Kept out of the Next build on purpose: it must arrive as a
// single classic script with no module graph of its own.
import { build } from 'esbuild';

await build({
  entryPoints: ['src/lens/index.ts'],
  bundle: true,
  format: 'iife',
  target: 'es2019',
  minify: true,
  legalComments: 'none',
  outfile: 'public/lens.js',
  define: { 'process.env.NODE_ENV': '"production"' },
});

console.log('public/lens.js written');
