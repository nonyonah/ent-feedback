import {createRequire} from 'node:module';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {build} from 'esbuild';

const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const base=process.argv[2]||'http://localhost:3000/widget-preview/demos';
const output=resolve(process.argv[3]||'demo-exports');
const ids=(process.env.DEMOS||'voting,submit,roadmap,conversations,widget,slack,manage').split(',');
const width=Number(process.env.DEMO_WIDTH||800),fps=25;
const work=mkdtempSync(join(tmpdir(),'ent-demo-clock-'));
await build({entryPoints:['src/components/demos/kit/clock.ts'],bundle:true,format:'iife',globalName:'EntClock',outfile:join(work,'clock.js')});
const clock=readFileSync(join(work,'clock.js'),'utf8');
mkdirSync(output,{recursive:true});
const browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{});
try{
 for(const id of ids){
  const page=await browser.newPage({viewport:{width,height:700},deviceScaleFactor:2});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.addInitScript({content:clock+';EntClock.installVirtualClock({fps:25});'});
  const url=new URL(base);url.searchParams.set('scene',id);url.searchParams.set('capture','1');
  await page.goto(url.href,{waitUntil:'domcontentloaded'});
  await page.waitForSelector('.ss-stage');
  await page.evaluate(async()=>{await document.fonts.ready;await window.__stageshow.clock.flushLayout();await window.__stageshow.clock.settle();});
  const stage=page.locator('.ss-stage');
  const bounds=await stage.boundingBox();
  const clip={x:Math.floor(bounds.x),y:Math.floor(bounds.y),width:Math.floor(bounds.width/2)*2,height:Math.floor(bounds.height/2)*2};
  await page.evaluate(()=>{
   window.entLoopCount=0;
   const node=document.querySelector('.ss-stage');
   if(node.dataset.mark==='opening')window.entLoopCount=1;
   new MutationObserver(()=>{if(node.dataset.mark==='opening')window.entLoopCount++;}).observe(node,{attributes:true,attributeFilter:['data-mark']});
  });
  const destination=join(output,id+(width<600?'-mobile':'')+'.mp4');
  const encoder=spawn(process.env.FFMPEG_PATH||'ffmpeg',['-y','-f','image2pipe','-vcodec','png','-framerate',String(fps),'-i','pipe:0','-an','-c:v','libx264','-pix_fmt','yuv420p','-crf','20','-movflags','+faststart',destination],{stdio:['pipe','ignore','pipe']});
  let diagnostic='';encoder.stderr.on('data',data=>diagnostic+=data);
  const encoded=once(encoder,'close');
  const marks=[],frames=join(output,id+(width<600?'-mobile':'')+'-frames');mkdirSync(frames,{recursive:true});
  let count=0,completedLoop=false;
  for(;count<fps*18;count++){
   const image=await page.screenshot({clip});
   if(!encoder.stdin.write(image))await once(encoder.stdin,'drain');
   if(count%fps===0)writeFileSync(join(frames,String(count/fps).padStart(2,'0')+'.png'),image);
   await page.evaluate(async()=>{await window.__stageshow.clock.step();});
   const snapshot=await page.evaluate(()=>({mark:document.querySelector('.ss-stage').dataset.mark,loops:window.entLoopCount,time:window.__stageshow.clock.now()}));
   if(marks.at(-1)?.mark!==snapshot.mark)marks.push({frame:count,...snapshot});
   if(snapshot.loops>=2){completedLoop=true;break;}
  }
  encoder.stdin.end();
  const [code]=await encoded;
  if(code!==0)throw new Error('Video encoding failed: '+diagnostic.slice(-1000));
  writeFileSync(join(output,id+(width<600?'-mobile':'')+'-timeline.json'),JSON.stringify({id,width,fps,frames:count+1,seconds:(count+1)/fps,completedLoop,marks,errors},null,2));
  if(!completedLoop)throw new Error(id+': scene did not finish a complete loop within 18 seconds');
  if(errors.length)throw new Error(id+': '+errors.join('; '));
  console.log(id+': '+((count+1)/fps).toFixed(2)+'s -> '+destination);
  await page.close();
 }
}finally{await browser.close();}
