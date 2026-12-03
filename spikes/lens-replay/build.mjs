import {build} from '../../node_modules/esbuild/lib/main.js';
import {mkdir,writeFile} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
await mkdir(new URL('./dist/',import.meta.url),{recursive:true});
const sizes={};
for(const name of ['record','replay']){
  const result=await build({stdin:{contents:`export * from '@rrweb/${name}';`,resolveDir:new URL('.',import.meta.url).pathname},bundle:true,minify:true,format:'iife',globalName:name==='record'?'RRRecord':'RRReplay',write:false,platform:'browser',target:'es2020'});
  const bytes=result.outputFiles[0].contents;
  await writeFile(new URL(`./dist/${name}.js`,import.meta.url),bytes);
  sizes[name]={raw:bytes.length,gzip:gzipSync(bytes,{level:9}).length};
}
await writeFile(new URL('./dist/style.css',import.meta.url),readFileSync(new URL('./node_modules/@rrweb/replay/dist/style.css',import.meta.url)));
await writeFile(new URL('./bundle-sizes.json',import.meta.url),JSON.stringify(sizes,null,2));
console.log(sizes);
