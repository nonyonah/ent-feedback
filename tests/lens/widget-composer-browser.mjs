import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {build} from 'esbuild';

const require=createRequire(import.meta.url);

test('Widget composer consolidates reporting actions and preserves capture gates',{timeout:120000},async()=>{
 const {chromium}=require(process.env.PLAYWRIGHT_PATH||process.env.HOME+'/.capy/work/analytics-probe/node_modules/playwright');
 const output=await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import {WidgetPanel} from './src/components/feedback/widget';createRoot(document.getElementById('app')).render(<WidgetPanel embedded/>);`,loader:'tsx',resolveDir:process.cwd()},outfile:'app.js',bundle:true,write:false,jsx:'automatic',platform:'browser',define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'fixture',setup(b){
  const empty={'widget-chat':'WidgetChat','widget-changelog':'WidgetChangelog','roadmap':'Roadmap','notifications-panel':'NotificationsPanel','comment-thread':'CommentThread','trending-badge':'TrendingBadge','guest-email-notice':'GuestEmailNotice','widget-submit-notice':'WidgetSubmitNotice'};
  b.onResolve({filter:/(widget-chat|widget-changelog|roadmap|notifications-panel|comment-thread|trending-badge|guest-email-notice|widget-submit-notice)$/},a=>({path:a.path.split('/').pop(),namespace:'empty'}));
  b.onLoad({filter:/.*/,namespace:'empty'},a=>({loader:'js',contents:`export const ${empty[a.path]}=()=>null;`}));
  b.onResolve({filter:/^react(?:\/jsx-runtime)?$/,namespace:'fixture'},a=>({path:require.resolve(a.path)}));
  b.onResolve({filter:/^@\/(components\/feedback\/(project-provider|feedback-provider|lens-report)|server\/actions\/(lens|feedback)|lib\/(chat\/client|widget-analytics))$/},a=>({path:a.path,namespace:'fixture'}));
  b.onLoad({filter:/.*/,namespace:'fixture'},a=>{
   let contents='';
   if(a.path.endsWith('/project-provider'))contents=`export const useProject=()=>({project:{id:'synthetic',name:'Acme workspace',slug:'acme',chatEnabled:false},activeBoard:{id:'board',slug:'feedback'},widgetSettings:{enabled:!location.search.includes('paused'),showChangelog:true,details:'none',email:false,name:false,greeting:'',replyTime:'automatic'},selectBoard:()=>{}});`;
   else if(a.path.endsWith('/feedback-provider'))contents=`export const useFeedback=()=>({items:[],loading:false,vote:()=>{},retry:()=>{},addFeedback:async value=>{window.posted=value;return {id:'posted'}}});`;
   else if(a.path.endsWith('/lens-report'))contents=`import React from 'react';export const LensReport=({onDone})=><section aria-label="Synthetic Lens report"><h2>Visual report fixture</h2><button onClick={onDone}>Finish visual report</button></section>;`;
   else if(a.path.endsWith('/actions/lens'))contents=`export const loadLensCaptureConfigAction=async()=>({ok:true,data:{enabled:!location.search.includes('config=off')}});`;
   else if(a.path.endsWith('/actions/feedback'))contents=`export const loadWidgetTrendingAction=async()=>({ok:true,data:[]});`;
   else if(a.path.endsWith('/client'))contents=`export const useChatPolling=()=>({error:null,retry:()=>{}});export const chatRequest=async()=>({enabled:false});`;
   else contents=`export const emitWidgetAnalytics=()=>{};`;
   return {loader:'tsx',contents};
  });
 }}]});
 const postcss=require('postcss');const tailwind=require('@tailwindcss/postcss');
 const css=(await postcss([tailwind()]).process(await readFile('src/app/globals.css','utf8'),{from:process.cwd()+'/src/app/globals.css'})).css+'\n'+(output.outputFiles.find(file=>file.path.endsWith('.css'))?.text||'');
 const script=output.outputFiles.find(file=>file.path.endsWith('.js')).contents;
 const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/app.js'){res.setHeader('Content-Type','text/javascript');res.end(script);return;}
  if(url.pathname==='/style.css'){res.setHeader('Content-Type','text/css');res.end(css);return;}
  res.setHeader('Content-Type','text/html');
  if(url.pathname==='/embed')res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><style>html,body{margin:0;font-family:system-ui}#app{height:100dvh}</style><div id="app"></div><script src="/app.js"></script>');
  else res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;background:#f4f4f4}iframe{display:block;width:min(390px,100vw);height:800px;border:0;background:white;margin:auto}</style><iframe title="Synthetic widget" src="/embed${url.search}"></iframe><script>const frame=document.querySelector('iframe');window.sendVisibility=lens=>frame.contentWindow.postMessage({type:'ent:visibility',open:true,lens},location.origin);window.addEventListener('message',event=>{if(event.source===frame.contentWindow&&event.origin===location.origin&&event.data?.type==='ent:ready')window.sendVisibility(!location.search.includes('host=off'));});</script>`);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://localhost:'+server.address().port;
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1000,height:900}});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  const frame=page.frameLocator('iframe');
  const camera=frame.getByRole('button',{name:'Report a visual bug',exact:true});
  const search=frame.getByRole('button',{name:'Search existing posts',exact:true});
  const directory=process.env.HOME+'/.capy/work/lens-widget-composer';await mkdir(directory,{recursive:true});
  await page.goto(origin);
  assert.equal(await frame.getByRole('button',{name:'Report a bug',exact:true}).count(),0);
  await frame.getByRole('button',{name:'Submit report',exact:true}).click();
  await camera.waitFor();
  for(const button of [camera,search]){
   assert.equal((await button.innerText()).trim(),'','composer tools are icon-only');
   const box=await button.boundingBox();assert.ok(box.width>=44&&box.height>=44,'44px touch target');
  }
  const heading=await frame.getByRole('heading',{name:'Submit feedback',exact:true}).boundingBox();
  for(const button of [camera,search]){const box=await button.boundingBox();assert.ok(box.x>heading.x+heading.width,'tools sit opposite title');assert.ok(Math.abs(box.y+box.height/2-heading.y-heading.height/2)<2,'tools align with title');}
  await page.locator('iframe').screenshot({path:directory+'/composer-desktop.png'});
  await camera.click();await frame.getByRole('region',{name:'Synthetic Lens report'}).waitFor();
  await frame.getByRole('button',{name:'Finish visual report'}).click();
  assert.equal(await frame.getByRole('button',{name:'Report a bug',exact:true}).count(),0);
  assert.equal(await frame.getByRole('button',{name:'Submit feedback',exact:true}).count(),1);
  await frame.getByRole('button',{name:'Submit feedback',exact:true}).click();
  await search.click();
  assert.equal(await frame.getByRole('textbox',{name:'Search feedback',exact:true}).evaluate(node=>document.activeElement===node),true);
  await frame.getByRole('button',{name:'Submit feedback',exact:true}).click();
  for(const width of [390,320]){
   await page.setViewportSize({width,height:900});
   assert.equal(await frame.locator('html').evaluate(node=>node.scrollWidth<=innerWidth),true,'composer fits '+width+'px');
   const headingBox=await frame.getByRole('heading',{name:'Submit feedback',exact:true}).boundingBox();
   const cameraBox=await camera.boundingBox();assert.ok(cameraBox.x>=headingBox.x+headingBox.width,'title and tools do not overlap');
   await page.locator('iframe').screenshot({path:directory+'/composer-'+width+'.png'});
  }
  for(const query of ['?host=off','?config=off','?paused']){
   await page.goto(origin+query);await frame.getByRole('button',{name:'Submit report',exact:true}).click();
   await frame.getByRole('heading',{name:'Submit feedback',exact:true}).waitFor();
   assert.equal(await camera.count(),0,'camera is gated by '+query);
   if(query==='?host=off'){
    await frame.locator('body').evaluate(()=>window.postMessage({type:'ent:visibility',open:true,lens:true},location.origin));
    await page.waitForTimeout(100);assert.equal(await camera.count(),0,'self-sent capability message is rejected');
    await page.evaluate(()=>window.sendVisibility(true));await camera.waitFor();
   }
  }
  await page.goto(origin);await frame.getByRole('button',{name:'Submit report',exact:true}).click();
  await frame.getByPlaceholder('Submission title').fill('A useful idea');
  await frame.getByRole('textbox',{name:'Your feedback'}).fill('A regular feedback submission still works.');
  await frame.getByRole('button',{name:'Post',exact:true}).click();
  await frame.getByRole('tabpanel',{name:'Feedback'}).getByRole('heading',{name:'Feedback posted',exact:true}).waitFor();
  assert.deepEqual(await frame.locator('body').evaluate(()=>({title:window.posted.title,description:window.posted.description})),{title:'A useful idea',description:'A regular feedback submission still works.'});
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({composerTools:true,captureGates:true,trustedParentHandshake:true,searchFocus:true,regularCompose:true,narrowWidths:[320,390],screenshots:directory}));
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});
