import { build } from 'esbuild';

for(const [entry,outfile] of [['index','lens'],['screenshot','lens-screenshot'],['replay','lens-replay']])await build({
  entryPoints: ['src/lens/'+entry+'.ts'],
  bundle: true,
  format: 'iife',
  target: 'es2019',
  minify: true,
  legalComments: 'none',
  outfile: 'public/'+outfile+'.js',
  define: { 'process.env.NODE_ENV': '"production"' },
});

console.log('Lens host, lazy screenshot and disabled replay bundles written');
