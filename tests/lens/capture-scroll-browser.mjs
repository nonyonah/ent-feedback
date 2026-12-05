import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import sharp from 'sharp';

const require=createRequire(import.meta.url);

const bands=`<div class="band" style="background:#dc2626">Red band</div><div class="band" style="background:#16a34a">Green band</div><div class="band" style="background:#2563eb">Blue band</div>`;
const pages={
  '/':`<!doctype html><meta charset="utf-8"><title>Long page</title><style>html,body{margin:0;font:16px/1.4 system-ui,sans-serif}.band{height:1000px;padding:24px;box-sizing:border-box;color:#fff;font-size:28px}</style>${bands}`,
  '/root-box':`<!doctype html><meta charset="utf-8"><title>App shell</title><style>html,body{height:100%;margin:0;font:16px/1.4 system-ui,sans-serif}.band{height:1000px;padding:24px;box-sizing:border-box;color:#fff;font-size:28px}</style>${bands}`,
};

test('A scrolled page captures the viewport the visitor is looking at',{timeout:180000},async()=>{
  const {chromium}=require(process.env.PLAYWRIGHT_PATH||process.env.HOME+'/.capy/work/analytics-probe/node_modules/playwright');
  const server=createServer(async(req,res)=>{
    if(req.url==='/lens-screenshot.js'){res.setHeader('Content-Type','text/javascript');res.end(await readFile('public/lens-screenshot.js'));return;}
    const html=pages[req.url];
    res.setHeader('Content-Type','text/html');res.end(html??pages['/']);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    for(const path of Object.keys(pages)){
      const view=await browser.newPage({viewport:{width:1000,height:800}});
      await view.goto(origin+path);
      await view.evaluate(async()=>{await new Promise(resolve=>{const script=document.createElement('script');script.src='/lens-screenshot.js';script.onload=resolve;document.head.append(script);});});
      const capture=async scrollY=>{
        await view.evaluate(y=>window.scrollTo(0,y),scrollY);
        await view.waitForTimeout(200);
        assert.equal(await view.evaluate(()=>Math.round(window.scrollY)),scrollY,'fixture scrolled');
        const data=await view.evaluate(()=>window.__entLensScreenshot([]));
        assert.ok(data&&data.startsWith('data:image/webp;base64,'),'a scrolled page still produces a capture');
        const bytes=Buffer.from(data.split(',')[1],'base64');
        const {width,height}=await sharp(bytes).metadata();
        assert.deepEqual({width,height},{width:1000,height:800},'the capture is the viewport');
        const {data:pixels,info}=await sharp(bytes).extract({left:490,top:390,width:20,height:20}).raw().toBuffer({resolveWithObject:true});
        return [0,1,2].map(channel=>Math.round(pixels.filter((_,index)=>index%info.channels===channel).reduce((total,value)=>total+value,0)/(pixels.length/info.channels)));
      };
      const top=await capture(0);
      assert.ok(top[0]>200&&top[1]<120&&top[2]<120,path+' shows its first band, got '+top);
      const middle=await capture(1100);
      assert.ok(middle[1]>120&&middle[0]<120&&middle[2]<120,path+' shows the band under the viewport, got '+middle);
      const bottom=await capture(2100);
      assert.ok(bottom[2]>180&&bottom[0]<120&&bottom[1]<160,path+' shows its last band, got '+bottom);
      console.log(JSON.stringify({path,top,middle,bottom,viewport:[1000,800]}));
      await view.close();
    }
  }finally{
    await browser.close();
    await new Promise(resolve=>server.close(resolve));
  }
});
