import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_PATH||`${process.env.HOME}/.capy/work/analytics-probe/node_modules/playwright`);
const base=fileURLToPath(new URL('.',import.meta.url));
const server=createServer(async(req,res)=>{
  try{const path=new URL(req.url,'http://localhost').pathname;if(path.includes('..'))throw Error();const body=await readFile(base+(path==='/'?'/index.html':path));res.setHeader('Content-Type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html');res.end(body);}catch{res.writeHead(404);res.end();}
});
await new Promise(resolve=>server.listen(18765,'0.0.0.0',resolve));
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-precise-memory-info','--js-flags=--expose-gc']});
const context=await browser.newContext({viewport:{width:1280,height:800}});
const names=['plain','dashboard','form','media','animation'];
const results={browser:browser.version(),node:process.version,started:new Date().toISOString(),pages:[]};
try{
  await Promise.all(names.map(async name=>{
    const page=await context.newPage();
    await page.goto(`http://localhost:18765/pages/${name}.html?token=PAGE_URL_CANARY_987#HASH_CANARY_987`);
    await page.addScriptTag({url:'http://localhost:18765/dist/record.js'});
    const session=await context.newCDPSession(page);
    await session.send('HeapProfiler.collectGarbage');
    const before=await session.send('Runtime.getHeapUsage');
    await page.evaluate(()=>{window.events=[];window.stopRecord=RRRecord.record({emit:event=>events.push(event),maskAllInputs:true,maskTextSelector:'*',blockSelector:'img,video,canvas,iframe,svg',recordCanvas:false,recordCrossOriginIframes:false,checkoutEveryNth:50});});
    const start=Date.now();
    for(let i=0;i<30;i++){
      await page.mouse.move(30+i*20,100+i%5*30);
      await page.evaluate(i=>window.scrollTo(0,i%2*300),i);
      if(name==='form')await page.locator('input[type=email]').fill(`typed-${i}@example.test`);
      await page.waitForTimeout(Math.max(0,start+(i+1)*1000-Date.now()));
    }
    await page.evaluate(()=>stopRecord());
    await session.send('HeapProfiler.collectGarbage');
    const after=await session.send('Runtime.getHeapUsage');
    const events=await page.evaluate(()=>events);
    const text=JSON.stringify(events);
    const canaries=['PASSWORD_CANARY_987','email-input-canary@example.test','email-text-canary@example.test','URL_CANARY_987','FRAGMENT_CANARY_987','DATA_CANARY_987','PAGE_URL_CANARY_987','HASH_CANARY_987','typed-29@example.test'];
    results.pages.push({name,elapsedMs:Date.now()-start,eventCount:events.length,rawBytes:Buffer.byteLength(text),gzipBytes:gzipSync(text,{level:9}).length,eventsPerSecond:events.length/30,retainedHeapDeltaBytes:after.usedSize-before.usedSize,leaks:canaries.filter(c=>text.includes(c))});
    await writeFile(new URL(`./events-${name}.json`,import.meta.url),text);
    await page.close();
  }));
  const page=await context.newPage();
  await page.goto('http://localhost:18765/pages/plain.html');
  await page.addScriptTag({url:'http://localhost:18765/dist/record.js'});
  results.storm=await page.evaluate(async()=>{
    let events=[],mutations=0;const start=performance.now();
    const stop=RRRecord.record({emit:e=>events.push(e),maskAllInputs:true,maskTextSelector:'*',checkoutEveryNth:50});
    const timer=setInterval(()=>{for(let i=0;i<100;i++){const n=document.createElement('span');n.textContent='storm '+Math.random();document.body.append(n);mutations++;}},100);
    await new Promise(r=>setTimeout(r,10000));clearInterval(timer);stop();
    return {durationMs:performance.now()-start,domAdds:mutations,eventCount:events.length,rawBytes:new TextEncoder().encode(JSON.stringify(events)).length,events};
  });
  results.storm.gzipBytes=gzipSync(JSON.stringify(results.storm.events),{level:9}).length;
  delete results.storm.events;
  await page.goto('http://localhost:18765/pages/plain.html');
  await page.addScriptTag({url:'http://localhost:18765/dist/record.js'});
  const ring=await page.evaluate(async()=>{
    const events=[];const stop=RRRecord.record({emit:e=>events.push(e),maskAllInputs:true,maskTextSelector:'*',checkoutEveryNth:50});
    const start=Date.now();const timer=setInterval(()=>{document.querySelector('p').textContent='tick '+Date.now();},100);
    await new Promise(r=>setTimeout(r,65000));clearInterval(timer);stop();return {events,start,end:Date.now()};
  });
  const {snapshotWindow}=await import('./privacy.test.mjs');
  const retained=snapshotWindow(ring.events,ring.end-30000);
  results.ring={fullSnapshots:ring.events.filter(e=>e.type===2).length,totalEvents:ring.events.length,retainedEvents:retained.length,retainedMs:ring.end-retained.find(e=>e.type===2).timestamp,firstTypes:retained.slice(0,3).map(e=>e.type),gzipBytes:gzipSync(JSON.stringify(retained)).length};
  await page.goto('http://localhost:18765/');
  const formEvents=JSON.parse(await readFile(new URL('./events-form.json',import.meta.url),'utf8'));
  results.player=await page.evaluate(async events=>{
    window.hostScriptExecuted=false;window.inlineExecuted=false;
    const player=new RRReplay.Replayer(events,{root:document.querySelector('#player'),speed:1,mouseTail:true});
    player.play();await new Promise(r=>setTimeout(r,2000));
    const iframe=document.querySelector('#player iframe');
    const mouse=document.querySelector('.replayer-mouse');
    const label=document.createElement('span');label.textContent='Visitor 1234';mouse?.append(label);
    const attached=!!mouse?.contains(label);
    window.dispatchEvent(new Event('resize'));window.scrollTo(0,100);player.setConfig({speed:4});player.pause(15000);player.play(15000);
    await new Promise(r=>setTimeout(r,1000));
    const frame=iframe.contentWindow;
    const button=frame.document.querySelector('button');button?.dispatchEvent(new frame.MouseEvent('click',{bubbles:true}));
    const output={sandbox:iframe.getAttribute('sandbox'),attached,survives:document.querySelector('.replayer-mouse')?.contains(label),hostScript:window.hostScriptExecuted,hostInline:window.inlineExecuted,replayScript:!!frame.hostScriptExecuted,replayInline:!!frame.inlineExecuted,scriptTags:frame.document.querySelectorAll('script').length,inlineHandler:button?.getAttribute('onclick'),compressionStream:typeof CompressionStream};
    player.destroy();return output;
  },formEvents);
  results.ring.replay=await page.evaluate(async events=>{try{const player=new RRReplay.Replayer(events,{root:document.querySelector('#player')});player.play();await new Promise(resolve=>setTimeout(resolve,1000));const ok=!!document.querySelector('#player iframe')?.contentDocument?.querySelector('p');player.destroy();return {constructed:true,paragraphPresent:ok};}catch(e){return {error:String(e)}}},retained);
  await page.close();
  await writeFile(new URL('./results.json',import.meta.url),JSON.stringify(results,null,2));
  console.log(JSON.stringify(results,null,2));
}finally{await browser.close();server.close();}
