import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';

test('widget home has one reporting action leading to the composer',async()=>{
 const app=await build({stdin:{contents:`import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';import {WidgetHome} from './src/components/feedback/widget-home';export const render=()=>renderToStaticMarkup(<WidgetHome workspaceId="synthetic" active={false} chatEnabled={false} draft="" onDraft={()=>{}} onChat={()=>{}} onReport={()=>{}} onFeedback={()=>{}} onSeeAll={()=>{}}/>);`,loader:'tsx',resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'cjs',jsx:'automatic',plugins:[{name:'boundaries',setup(b){
  b.onResolve({filter:/^@\/(server\/actions\/feedback|lib\/chat\/client)$/},a=>({path:a.path,namespace:'fixture'}));
  b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:a.path.endsWith('/client')?'export const useChatPolling=()=>({error:null,retry:()=>{}});':'export const loadWidgetTrendingAction=async()=>({ok:true,data:[]});'}));
 }}]});
 const mod={exports:{}};
 new Function('require','module','exports',app.outputFiles[0].text)(createRequire(import.meta.url),mod,mod.exports);
 const html=(mod.exports as {render:()=>string}).render();
 assert.equal((html.match(/Submit report/g)||[]).length,1);
 assert.doesNotMatch(html,/Report a bug|Report a visual bug/);
});

test('the first-party widget opts into host capture only behind the Lens flag',async()=>{
 const support=await readFile('src/components/support/support-widget.tsx','utf8');
 assert.match(support,/data-lens=\{features\.lens\?'on':undefined\}/);
});

test('the board action floats over the list and the nav stays in flow',async()=>{
 const [widget,sidebar,settings]=await Promise.all(['src/components/feedback/widget.tsx','src/components/feedback/dashboard-sidebar.tsx','src/components/feedback/dashboard-settings.tsx'].map(path=>readFile(path,'utf8')));
 assert.ok(widget.includes('pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center bg-gradient-to-t from-background'));
 assert.ok(widget.includes('submitStyle+" pointer-events-auto"'));
 assert.ok(widget.includes('overscroll-contain px-4 pb-20'),'the list reserves room to scroll behind the action');
 assert.ok(widget.includes('aria-label="Widget navigation" className="shrink-0 border-t'),'the nav stays in flow');
 assert.equal(widget.includes('aria-label="Widget navigation" className="absolute'),false,'the nav never covers panel controls');
 for(const source of [widget,sidebar,settings])assert.equal(source.includes('md:h-[30px]'),false,'no stale row height token');
 assert.ok(sidebar.includes('md:h-7 [&>svg]:size-[15px]'));assert.ok(settings.includes('md:h-7 [&>svg]:size-[15px]'));
 assert.ok(sidebar.includes('text-[10.5px] font-semibold uppercase leading-4 tracking-[0.4px]'));assert.ok(settings.includes('text-[10.5px] font-semibold uppercase leading-4 tracking-[0.4px]'));
});
