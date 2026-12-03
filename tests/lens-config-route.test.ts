import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'esbuild';

test('public config endpoint returns only flags and masks, rate limits, and caches briefly',async()=>{
  const fixture={flag:true,reads:0,rates:[] as string[],settings:{enabled:true,screenshotEnabled:true,consoleEnabled:false,networkEnabled:true,replayEnabled:false,maskSelectors:['.private'],reporterName:'never-public',objectKey:'never-public'},queries:0};
  const output=await build({entryPoints:['src/app/api/public/lens-config/route.ts'],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',plugins:[{name:'test-boundaries',setup(b){
    b.onResolve({filter:/^(server-only|@\/lib\/features|@\/server\/(db\/client|read-budget|rate-limit))$/},a=>({path:a.path,namespace:'fixture'}));
    b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:a.path==='server-only'?'':a.path.endsWith('/features')?'export const features={get lens(){return fixture.flag}};':a.path.endsWith('/read-budget')?'export async function limitFeedbackReadRequest(){fixture.reads++}':a.path.endsWith('/rate-limit')?'export async function consumeRateLimit(key){fixture.rates.push(key)}':'export const getDb=()=>({select:()=>({from:()=>({leftJoin:()=>({where:()=>({limit:async()=>{fixture.queries++;return [{settings:fixture.settings}]}})})})})});'}));
  }}]});
  const compiled={exports:{}};
  new Function('require','module','exports','fixture',output.outputFiles[0].text)(createRequire(import.meta.url),compiled,compiled.exports,fixture);
  const route=compiled.exports as {GET:(request:Request)=>Promise<Response>};
  const response=await route.GET(new Request('https://ent.test/api/public/lens-config?project=acme'));
  assert.equal(response.status,200);
  assert.equal(response.headers.get('Cache-Control'),'public, max-age=15');
  assert.equal(response.headers.get('Access-Control-Allow-Origin'),'*');
  assert.deepEqual(await response.json(),{lens:true,screenshot:true,console:false,network:true,replay:false,mask_selectors:['.private']});
  assert.equal(fixture.reads,1);assert.deepEqual(fixture.rates,['lens-config:acme']);
  fixture.flag=false;
  const queries=fixture.queries;
  assert.deepEqual(await (await route.GET(new Request('https://ent.test/api/public/lens-config?project=acme'))).json(),{lens:false,screenshot:false,console:false,network:false,replay:false,mask_selectors:[]});
  assert.equal(fixture.queries,queries);
  const invalid=await route.GET(new Request('https://ent.test/api/public/lens-config'));
  assert.equal(invalid.status,400);
  assert.deepEqual(await invalid.json(),{lens:false,screenshot:false,console:false,network:false,replay:false,mask_selectors:[]});
});
