import {test} from 'node:test';
import assert from 'node:assert/strict';
import {installCollector} from '../src/lens/collector';
import {readFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';

function host(){
  const listeners=new Map<string,(()=>void)[]>();
  return {console:{error:(...args:unknown[])=>args.length},fetch:async()=>new Response(null,{status:500}),location:{href:'https://host.test/page'},history:{pushState:()=>undefined,replaceState:()=>undefined},addEventListener:(type:string,fn:()=>void)=>listeners.set(type,[...(listeners.get(type)??[]),fn]),removeEventListener:(type:string,fn:()=>void)=>listeners.set(type,(listeners.get(type)??[]).filter(f=>f!==fn)),listeners};
}

test('collector enforces both limits, resets on SPA navigation, and restores history',async()=>{
  const page=host(),push=page.history.pushState;
  const collector=installCollector(page as never);
  for(let i=0;i<25;i++){page.console.error('error '+i);await (page.fetch as typeof fetch)('/api/fail?secret=x');}
  assert.equal(collector.snapshot().consoleErrors.length,20);
  assert.equal(collector.snapshot().networkFailures.length,20);
  assert.equal(collector.snapshot().networkFailures[0].path,'/api/fail');
  page.history.pushState();assert.equal(collector.snapshot().consoleErrors.length,0);
  page.console.error('next');page.listeners.get('popstate')?.forEach(fn=>fn());
  assert.equal(collector.snapshot().consoleErrors.length,0);
  collector.teardown();assert.equal(page.history.pushState,push);
});

test('collector self-disables on internal failures without swallowing host calls',()=>{
  const page=host(),original=page.console.error,originalFetch=page.fetch;
  const collector=installCollector(page as never);
  const broken={toString:()=>{throw Error('cannot serialize')}};
  for(let i=0;i<3;i++)assert.equal(page.console.error(broken),1);
  assert.equal(collector.broken(),true);assert.equal(collector.failures(),3);
  assert.equal(page.console.error,original);assert.equal(page.fetch,originalFetch);
});

test('teardown leaves later host instrumentation intact and respects disabled collection',()=>{
  const page=host(),original=page.fetch;
  const disabled=installCollector(page as never,{console:false,network:false});
  assert.equal(page.fetch,original);page.console.error('ignored');assert.equal(disabled.snapshot().consoleErrors.length,0);disabled.teardown();
  const collector=installCollector(page as never),later=()=>0;
  page.console.error=later;collector.teardown();assert.equal(page.console.error,later);
});

test('in-flight requests do not append after teardown and retain native failures',async()=>{
  const page=host();let finish:((response:Response)=>void)|undefined;
  page.fetch=()=>new Promise<Response>(resolve=>{finish=resolve;});
  const collector=installCollector(page as never);
  const request=(page.fetch as typeof fetch)('/fail');collector.teardown();finish!(new Response(null,{status:500}));
  assert.equal((await request).status,500);assert.equal(collector.snapshot().networkFailures.length,0);
});

test('failed fetch preserves the original error object and records a body-free path',async()=>{
  const page=host(),error=Error('native failure');page.fetch=async()=>{throw error;};
  const collector=installCollector(page as never);
  await assert.rejects(()=>(page.fetch as typeof fetch)('https://host.test/api/fail?secret=private',{method:'POST',body:'PRIVATE_BODY'}),value=>value===error);
  assert.equal(collector.snapshot().networkFailures[0].path,'/api/fail');
  assert.equal(collector.snapshot().networkFailures[0].status,0);
  assert.equal(JSON.stringify(collector.snapshot()).includes('PRIVATE_BODY'),false);
  collector.teardown();
});

test('recorder and screenshot stay separate from the host bundle and fit the recorder budget',()=>{
  const hostBundle=readFileSync('public/lens.js','utf8'),replay=readFileSync('public/lens-replay.js','utf8');
  assert.ok(hostBundle.includes('lens-screenshot.js'));
  assert.equal(hostBundle.includes('domToCanvas'),false);
  assert.equal(hostBundle.includes('recordCanvas'),false);
  assert.equal(replay.includes('__entLensReplay'),true);
  assert.ok(gzipSync(replay).length<40000);
});
