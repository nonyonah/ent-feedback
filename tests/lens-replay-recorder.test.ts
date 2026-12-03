import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'esbuild';

test('recorder uses restrictive options and restores itself after three internal failures',async()=>{
  const fixture={options:null as null|{maskAllInputs:boolean;maskTextSelector:string;blockSelector:string;recordCanvas:boolean;recordCrossOriginIframes:boolean;errorHandler:()=>boolean},stopped:0,notified:0};
  const output=await build({entryPoints:['src/lens/replay.ts'],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',plugins:[{name:'recorder',setup(b){
    b.onResolve({filter:/^@rrweb\/record$/},()=>({path:'record',namespace:'fixture'}));
    b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export function record(options){fixture.options=options;return ()=>fixture.stopped++}record.mirror={getNode:()=>null};record.takeFullSnapshot=()=>{};record.addCustomEvent=()=>{};'}));
  }}]});
  const host={addEventListener:()=>{},dispatchEvent:()=>{fixture.notified++;},__entLensReplay:undefined as undefined|{start:(masks:string[])=>void;stop:()=>void;snapshot:()=>unknown}};
  const compiled={exports:{}};
  new Function('require','module','exports','fixture','window','document','MutationObserver',output.outputFiles[0].text)(createRequire(import.meta.url),compiled,compiled.exports,fixture,host,{documentElement:{},querySelector:()=>null,createTreeWalker:()=>({nextNode:()=>null})},class{observe(){}disconnect(){}});
  try{
    host.__entLensReplay!.start(['.private']);const options=fixture.options!;
    assert.equal(options.maskAllInputs,true);assert.equal(options.maskTextSelector,'[data-ent-mask]');
    for(const tag of ['img','video','canvas','iframe','svg','.private'])assert.ok(options.blockSelector.includes(tag));
    assert.equal(options.recordCanvas,false);assert.equal(options.recordCrossOriginIframes,false);
    options.errorHandler();options.errorHandler();assert.equal(fixture.stopped,0);
    options.errorHandler();assert.equal(fixture.stopped,1);assert.ok(fixture.notified>0);assert.equal(host.__entLensReplay!.snapshot(),null);
  }finally{host.__entLensReplay!.stop();}
});
