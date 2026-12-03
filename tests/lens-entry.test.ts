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
