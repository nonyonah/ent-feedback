import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile,readdir,mkdir,writeFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {build} from 'esbuild';
const require=createRequire(import.meta.url);

test('real recorder masks a rolling window and uploads only after checked submission',{timeout:210000},async()=>{
  const {chromium}=require(process.env.PLAYWRIGHT_PATH||process.env.HOME+'/.capy/work/analytics-probe/node_modules/playwright');
  const app=await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import {LensReport} from './src/components/feedback/lens-report';createRoot(document.getElementById('app')).render(<LensReport onDone={()=>{}}/>);`,loader:'tsx',resolveDir:process.cwd()},jsx:'automatic',bundle:true,write:false,platform:'browser',format:'iife',define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'fixture',setup(b){
    b.onResolve({filter:/^@\/(server\/actions\/lens|components\/feedback\/project-provider)$/},a=>({path:a.path,namespace:'fixture'}));
    b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:a.path.includes('project-provider')?`export const useProject=()=>({project:{id:'00000000-0000-4000-8000-000000000001'},activeBoard:{id:'00000000-0000-4000-8000-000000000002'},publicUser:null});`:`export const loadLensCaptureConfigAction=async()=>({ok:true,data:{enabled:true,maskSelectors:['.private'],replayEnabled:true,replayDefaultChecked:false}});export const createLensReportAction=async(workspace,input)=>{window.submissions??=[];window.submissions.push(input);return {ok:true,data:{id:'fixture'}}};`}));
  }}]});
  let css='';for(const file of await readdir('.next/static/css'))if(file.endsWith('.css'))css+=await readFile('.next/static/css/'+file,'utf8');
  const requests=[],uploads=[];
  const server=createServer(async(req,res)=>{
    const url=new URL(req.url,'http://localhost:18769');requests.push(url.pathname);
    try{
      if(url.pathname==='/api/public/lens-config'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({lens:true,screenshot:false,console:false,network:false,replay:true,mask_selectors:['.private']}));return;}
      if(url.pathname==='/api/lens/replay'){
        const chunks=[];for await(const chunk of req)chunks.push(chunk);const form=await new Response(Buffer.concat(chunks),{headers:{'content-type':req.headers['content-type']}}).formData();
        const bytes=Buffer.from(await form.get('file').arrayBuffer());uploads.push({bytes,version:form.get('recorderVersion'),profile:form.get('maskingProfile')});
        res.setHeader('Content-Type','application/json');res.end(JSON.stringify({ok:true,data:{id:'00000000-0000-4000-8000-000000000003'}}));return;
      }
      if(url.pathname==='/app.js'){res.setHeader('Content-Type','text/javascript');res.end(app.outputFiles[0].contents);return;}
      if(url.pathname==='/style.css'){res.setHeader('Content-Type','text/css');res.end(css);return;}
      if(['/widget.js','/lens.js','/lens-replay.js'].includes(url.pathname)){res.setHeader('Content-Type','text/javascript');res.end(await readFile('public'+url.pathname));return;}
      if(url.pathname==='/player.js'){res.setHeader('Content-Type','text/javascript');res.end(await readFile('spikes/lens-replay/dist/replay.js'));return;}
      if(url.pathname==='/player'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><div id="player"></div><script src="/player.js"></script>');return;}
      if(url.pathname==='/embed'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/style.css"><style>html,body{margin:0;background:white;font-family:system-ui}#app{height:100vh;display:flex;flex-direction:column}</style><div id="app"></div><script src="/app.js"></script>');return;}
      if(url.pathname==='/'){res.setHeader('Content-Type','text/html');const heavy=url.searchParams.has('heavy')?Array.from({length:1000},(_,i)=>`<article><h2>Request ${i}</h2><p>Dashboard item ${i}</p><button>Open</button></article>`).join(''):'';res.end('<!doctype html><meta charset="utf-8"><style>body{font:16px system-ui;padding:32px}button{padding:12px}</style><h1>Replay fixture</h1><p>Replay fixture copy</p><p>api_key=CREDENTIAL_CANARY</p><input type="password" value="PASSWORD_CANARY"><a href="/account?token=URL_CANARY#FRAGMENT_CANARY" data-secret="DATA_CANARY">Account</a><div class="private">MASK_CANARY</div><button id="pay">Pay now</button>'+heavy+'<script src="/widget.js" data-project="replay" data-lens="on" data-release="phase3-test"></script>');return;}
      res.writeHead(404);res.end();
    }catch(error){res.writeHead(500);res.end(error.name);}
  });
  await new Promise(resolve=>server.listen(18769,'127.0.0.1',resolve));
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1200,height:1000}});
    await page.goto('http://localhost:18769/?token=PAGE_CANARY#HASH_CANARY');
    await page.waitForFunction(()=>!!window.__entLensReplay?.snapshot(),null,{timeout:30000});
    await page.waitForTimeout(35000);
    await page.evaluate(()=>{document.querySelector('p').textContent='MUTATION_TEXT_VISIBLE';document.querySelector('a').setAttribute('data-secret','MUTATION_DATA_CANARY');});
    await page.mouse.move(200,150);await page.locator('#ent-feedback-widget button').last().click();
    const frame=page.frameLocator('#ent-feedback-widget iframe');
    await frame.getByRole('button',{name:'Capture the page',exact:true}).click();await page.locator('#pay').click();
    const checkbox=frame.getByRole('checkbox',{name:'Include a replay of the last 30 seconds? Text is hidden.',exact:true});
    await checkbox.waitFor();assert.equal(await checkbox.isEnabled(),true);assert.equal(await checkbox.isChecked(),false);
    assert.equal(uploads.length,0);await checkbox.check();assert.equal(uploads.length,0,'checking alone must not upload');
    await frame.getByLabel('What went wrong?').fill('The payment button is broken.');
    const directory=process.env.HOME+'/.capy/work/lens-phase3';await mkdir(directory,{recursive:true});
    await page.locator('#ent-feedback-widget iframe').screenshot({path:directory+'/form.png'});
    await frame.getByRole('button',{name:'Send report',exact:true}).click();await frame.getByRole('heading',{name:'Bug report sent'}).waitFor({timeout:30000});
    assert.equal(uploads.length,1);assert.equal(uploads[0].version,'2.2.2');assert.equal(uploads[0].profile,'lens-redacted-v2');
    const text=gunzipSync(uploads[0].bytes).toString(),events=JSON.parse(text);
    for(const secret of ['CREDENTIAL_CANARY','PASSWORD_CANARY','URL_CANARY','FRAGMENT_CANARY','DATA_CANARY','MASK_CANARY','PAGE_CANARY','HASH_CANARY','MUTATION_DATA_CANARY'])assert.equal(text.includes(secret),false,secret);
    for(const readable of ['Replay fixture copy','MUTATION_TEXT_VISIBLE','Account'])assert.equal(text.includes(readable),true,readable);
    const first=events.find(event=>event.type===2),duration=events.at(-1).timestamp-first.timestamp;
    assert.ok(duration>=30000&&duration<=40000);assert.ok(uploads[0].bytes.length<500000);assert.equal(events.at(-1).data.tag,'ent:report');
    const submitted=await page.frames().find(f=>f.url().includes('/embed')).evaluate(()=>window.submissions[0]);assert.equal(submitted.replayId,'00000000-0000-4000-8000-000000000003');
    await writeFile(directory+'/events.json',text);
    const player=await browser.newPage();await player.goto('http://localhost:18769/player');
    const replay=await player.evaluate(async events=>{const replayer=new RRReplay.Replayer(events,{root:document.querySelector('#player')});replayer.play();await new Promise(resolve=>setTimeout(resolve,500));const frame=document.querySelector('#player iframe');const result={sandbox:frame.getAttribute('sandbox'),paragraph:!!frame.contentDocument.querySelector('p'),scriptCount:frame.contentDocument.querySelectorAll('script').length};replayer.destroy();return result;},events);
    assert.equal(replay.sandbox,'allow-same-origin');assert.equal(replay.paragraph,true);assert.equal(replay.scriptCount,0);await player.close();
    await page.goto('http://localhost:18769/');await page.waitForFunction(()=>!!window.__entLensReplay?.snapshot());
    await page.locator('#ent-feedback-widget button').last().click();await frame.getByRole('button',{name:'Capture the page',exact:true}).click();await page.locator('#pay').click();
    await frame.getByLabel('What went wrong?').fill('Send this report without a replay.');await frame.getByRole('button',{name:'Send report',exact:true}).click();await frame.getByRole('heading',{name:'Bug report sent'}).waitFor();
    assert.equal(uploads.length,1,'unchecked submission does not upload replay');
    assert.equal(await page.frames().find(f=>f.url().includes('/embed')).evaluate(()=>window.submissions[0].replayId),undefined);
    await page.goto('http://localhost:18769/');await page.waitForFunction(()=>!!window.__entLensReplay?.snapshot());
    await page.evaluate(()=>{for(let i=0;i<600;i++){const node=document.createElement('div');node.textContent='storm';document.body.append(node);}});
    await page.waitForFunction(()=>window.__entLensReplay?.snapshot()===null);
    await page.addInitScript(()=>window.addEventListener('ent:lens-replay-unavailable',event=>{window.replayPausedAt=Date.now();window.replayPauseReason=event.detail?.reason;}));
    await page.goto('http://localhost:18769/?heavy=1');await page.waitForFunction(()=>!!window.__entLensReplay);
    const heavyStarted=Date.now();await page.waitForTimeout(35000);
    const heavy=await page.evaluate(()=>({available:Boolean(window.__entLensReplay?.snapshot()),pausedAt:window.replayPausedAt??null,reason:window.replayPauseReason??null}));
    console.log(JSON.stringify({compressedBytes:uploads[0].bytes.length,rawBytes:Buffer.byteLength(text),events:events.length,durationMs:duration,leaks:false,uploadsBeforeSubmit:0,mutationStormPaused:true,replay,heavy:{availableAt35Seconds:heavy.available,pausedAfterMs:heavy.pausedAt?heavy.pausedAt-heavyStarted:null,reason:heavy.reason},evidence:directory}));
    await page.close();
  }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});
