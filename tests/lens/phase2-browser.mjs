import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {build} from 'esbuild';
const require=createRequire(import.meta.url);

test('Phase 2 real host picker screenshot and embed form',{timeout:120000},async()=>{
  const {chromium}=require(process.env.PLAYWRIGHT_PATH||process.env.HOME+'/.capy/work/analytics-probe/node_modules/playwright');
  const output=await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import {LensReport} from './src/components/feedback/lens-report';createRoot(document.getElementById('app')).render(<LensReport onDone={()=>{}}/>);`,loader:'tsx',resolveDir:process.cwd()},jsx:'automatic',bundle:true,write:false,platform:'browser',format:'iife',define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'boundaries',setup(b){
    b.onResolve({filter:/^@\/(server\/actions\/lens|components\/feedback\/project-provider)$/},a=>({path:a.path,namespace:'fixture'}));
    b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:a.path.includes('project-provider')?`export const useProject=()=>({project:{id:'00000000-0000-4000-8000-000000000001'},activeBoard:{id:'00000000-0000-4000-8000-000000000002'},publicUser:null,widgetSettings:{details:'optional',name:!new URL(location.href).searchParams.has('noname')}});`:`export const loadLensCaptureConfigAction=async()=>({ok:true,data:{enabled:true,maskSelectors:['.private']}});export const createLensReportAction=async(workspace,input)=>{window.submissions??=[];window.submissions.push(input);return {ok:true,data:{id:'fixture'}}};`}));
  }}]});
  const postcss=require('postcss');const tailwind=require('@tailwindcss/postcss');const css=(await postcss([tailwind()]).process(await readFile('src/app/globals.css','utf8'),{from:process.cwd()+'/src/app/globals.css'})).css;
  const requests=[];
  const server=createServer(async(req,res)=>{
    const url=new URL(req.url,'http://localhost:18767');requests.push(url.pathname);
    try{
      if(url.pathname==='/api/public/lens-config'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({lens:url.searchParams.get('project')!=='off',screenshot:true,console:true,network:true,replay:false,mask_selectors:['.private']}));return;}
      if(url.pathname==='/app.js'){res.setHeader('Content-Type','text/javascript');res.end(output.outputFiles[0].contents);return;}
      if(url.pathname==='/style.css'){res.setHeader('Content-Type','text/css');res.end(css);return;}
      if(['/widget.js','/lens.js','/lens-screenshot.js','/lens-replay.js'].includes(url.pathname)){res.setHeader('Content-Type','text/javascript');res.end(await readFile('public'+url.pathname));return;}
      if(url.pathname==='/embed'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/style.css"><style>html,body{margin:0;background:white;font-family:system-ui,sans-serif}#app{height:100vh;display:flex;flex-direction:column}</style><div id="app"></div><script src="/app.js"></script>');return;}
      if(url.pathname==='/'){res.setHeader('Content-Type','text/html');res.end(`<!doctype html><meta charset="utf-8"><style>body{font:16px system-ui;padding:32px}button{padding:16px}section{margin:32px 0}.private{background:red}</style><h1>Checkout test</h1><button id="pay">Pay now</button><section class="private">PRIVATE_CONTENT</section><input type="password" value="PRIVATE_PASSWORD"><script src="/widget.js" data-project="${url.searchParams.get('off')?'off':'test'}" data-lens="on" data-release="phase2-test"></script>`);return;}
      res.writeHead(404);res.end('Fixture failure');
    }catch{res.writeHead(500);res.end();}
  });
  await new Promise(resolve=>server.listen(18767,'127.0.0.1',resolve));
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1800,height:950}});
    await page.goto('http://localhost:18767/?off=1');await page.waitForTimeout(500);
    assert.equal(await page.evaluate(()=>!!window.__entLens),false);
    await page.goto('http://localhost:18767/');await page.waitForFunction(()=>!!window.__entLens);
    assert.equal(requests.includes('/lens-screenshot.js'),false,'screenshot code loads only on capture');
    await page.evaluate(()=>{console.error('fixture console failure');return fetch('/failed?token=PRIVATE_QUERY').catch(()=>{});});
    await page.locator('#ent-feedback-widget button').last().click();
    const frame=page.frameLocator('#ent-feedback-widget iframe');
    await frame.getByRole('button',{name:'Capture the page',exact:true}).waitFor();
    await page.frames().find(f=>f.url().includes('/embed')).evaluate(()=>{
      const data={type:'ent:lens-captured',pageUrl:'https://forged.test',viewport:{width:800,height:600},selector:'#forged',elementText:'forged',release:'fake',userAgent:'fake',elementBox:{x:0,y:0,width:10,height:10},consoleErrors:[],networkFailures:[]};
      window.dispatchEvent(new MessageEvent('message',{origin:'https://wrong-origin.test',source:parent,data}));
      window.dispatchEvent(new MessageEvent('message',{origin:location.origin,source:window,data}));
    });
    assert.equal(await frame.getByAltText('Captured page').count(),0);
    await page.evaluate(()=>window.postMessage({type:'ent:lens-start'},location.origin));
    await page.waitForTimeout(100);assert.equal(await page.locator('#ent-lens-overlay').count(),0,'wrong message source cannot start picker');
    await frame.getByRole('button',{name:'Capture the page',exact:true}).click();
    await page.locator('#ent-lens-overlay').waitFor({state:'attached'});
    await page.keyboard.press('Escape');
    await frame.getByRole('button',{name:'Capture the page',exact:true}).waitFor();
    await frame.getByRole('button',{name:'Capture the page',exact:true}).click();
    await page.locator('#pay').hover();await page.locator('#pay').click();
    await frame.getByAltText('Captured page').waitFor({timeout:30000});
    assert.ok(requests.includes('/lens-screenshot.js'));
    const image=await frame.getByAltText('Captured page').getAttribute('src');
    assert.ok(image.startsWith('data:image/webp;base64,'));
    assert.ok(Buffer.from(image.split(',')[1],'base64').length<2000000);
    const dimensions=await page.evaluate(async image=>{const bitmap=await createImageBitmap(await(await fetch(image)).blob());return {width:bitmap.width,height:bitmap.height}},image);
    assert.equal(dimensions.width,1600);
    const redPixels=await page.evaluate(async image=>{const bitmap=await createImageBitmap(await(await fetch(image)).blob());const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;const context=canvas.getContext('2d');context.drawImage(bitmap,0,0);const data=context.getImageData(0,0,canvas.width,canvas.height).data;let red=0;for(let i=0;i<data.length;i+=4)if(data[i]>180&&data[i+1]<60&&data[i+2]<60)red++;return red;},image);
    assert.equal(redPixels,0,'masked red section is absent from the screenshot');
    assert.equal(await page.locator('.private').evaluate(el=>getComputedStyle(el).opacity),'1','live host styles are untouched');
    await frame.getByLabel('Name (optional)',{exact:true}).fill('Test visitor');
    await frame.getByText('Your name will be public on the feedback post.',{exact:true}).waitFor();
    await frame.getByLabel('What went wrong?').fill('The pay button did not respond.');
    const directory=process.env.HOME+'/.capy/work/lens-phase2';await mkdir(directory,{recursive:true});
    await page.screenshot({path:directory+'/capture.png'});
    await page.locator('#ent-feedback-widget iframe').screenshot({path:directory+'/form.png'});
    await writeFile(directory+'/captured.webp',Buffer.from(image.split(',')[1],'base64'));
    await frame.getByRole('button',{name:'Remove screenshot'}).click();
    await frame.getByRole('button',{name:'Send report',exact:true}).click();
    await frame.getByRole('heading',{name:'Bug report sent'}).waitFor();
    const submitted=await page.frames().find(f=>f.url().includes('/embed')).evaluate(()=>window.submissions[0]);
    assert.equal(submitted.imageData,undefined);assert.equal(submitted.name,'Test visitor');assert.equal(submitted.release,'phase2-test');
    assert.equal(submitted.consoleErrors[0],'fixture console failure');assert.equal(submitted.networkFailures[0].path,'/failed');
    assert.equal(JSON.stringify(submitted).includes('PRIVATE_QUERY'),false);
    assert.equal(requests.includes('/lens-replay.js'),false);
    console.log(JSON.stringify({dimensions,bytes:Buffer.from(image.split(',')[1],'base64').length,release:submitted.release,console:submitted.consoleErrors,network:submitted.networkFailures,screenshotRemoved:submitted.imageData===undefined,replayLoaded:false,evidence:directory}));
    await page.route('**/lens-screenshot.js',route=>route.abort());
    await page.goto('http://localhost:18767/');await page.waitForFunction(()=>!!window.__entLens);
    await page.locator('#ent-feedback-widget button').last().click();
    await frame.getByRole('button',{name:'Capture the page',exact:true}).click();await page.locator('#pay').click();
    await frame.getByText('No screenshot',{exact:true}).waitFor({timeout:15000});
    await frame.getByLabel('What went wrong?').fill('Capture failed but the report still works.');
    await frame.getByRole('button',{name:'Send report',exact:true}).click();
    await frame.getByRole('heading',{name:'Bug report sent'}).waitFor();
    const standalone=await browser.newPage();await standalone.goto('http://localhost:18767/embed?noname=1',{referer:'http://localhost:18767/'});
    await standalone.getByRole('button',{name:'Capture the page',exact:true}).waitFor();
    await standalone.evaluate(()=>{window.dispatchEvent(new MessageEvent('message',{origin:location.origin,source:parent,data:{type:'ent:lens-captured',pageUrl:'https://fixture.test',viewport:{width:800,height:600},selector:'button',elementText:'Pay',release:'',elementBox:{x:0,y:0,width:10,height:10},userAgent:'fixture',consoleErrors:[],networkFailures:[]}}));});
    await standalone.getByLabel('What went wrong?').waitFor();
    assert.equal(await standalone.getByLabel('Name (optional)',{exact:true}).count(),0,'the name field respects the widget toggle');
    await standalone.close();
    await page.close();
  }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});
