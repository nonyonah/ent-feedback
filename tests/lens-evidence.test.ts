import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
const require=createRequire(import.meta.url);

test('Lens evidence reaches Linear and Slack without ever exposing a replay URL',async()=>{
 const [linear,slack,widget]=await Promise.all(['src/server/connected-apps/linear.ts','src/server/chat/notifications.ts','src/components/feedback/lens-context.tsx'].map(path=>readFile(path,'utf8')));
 assert.ok(linear.includes('lensEvidenceText(evidence)'),'the Linear issue body carries the evidence block');
 assert.ok(linear.includes('lensEvidence(tx,{workspaceId:input.workspaceId,feedbackId:post.id'),'evidence is read inside the same transaction');
 assert.ok(slack.includes('lensEvidence(db,{workspaceId:p.workspaceId,feedbackId:p.feedbackId'),'the Slack payload carries the evidence');
 assert.ok(slack.includes('images=[evidence.screenshotUrl,...images]'),'the screenshot becomes a Slack image block');
 for(const source of [linear,slack,widget])assert.equal(source.includes('/api/lens/replay'),false,'no replay URL is ever published');
 assert.ok(slack.includes('members only'),'the replay is only named as private to the workspace');
});

test('the evidence text names what the visitor saw and keeps the screenshot inline',async()=>{
 const output=await build({stdin:{contents:`import {lensEvidenceText} from './src/server/lens/evidence';export {lensEvidenceText};`,loader:'tsx',resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'cjs',packages:'external',plugins:[{name:'boundaries',setup(b){
  b.onResolve({filter:/^(server-only|@\/(server\/db\/(schema|client)|lib\/lens-cursor))$/},a=>({path:a.path,namespace:'fixture'}));
  b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:a.path==='server-only'?'':a.path.endsWith('/lens-cursor')?'export const lensBrowser=()=>null;':'export const attachments={},feedback={},lensReplays={},lensReports={},lensSettings={},workspaces={};'}));
 }}]});
 const mod={exports:{}};
 new Function('require','module','exports',output.outputFiles[0].text)(createRequire(import.meta.url),mod,mod.exports);
 const {lensEvidenceText}=mod.exports as {lensEvidenceText:(value:unknown)=>string};
 const text=lensEvidenceText({pagePath:'/checkout',viewport:'1280×800',browser:'Chrome',release:'1.2.3',selector:'#pay',elementText:'Pay now',screenshotUrl:'https://ent.test/api/attachments/shot',replay:true});
 for(const expected of ['## Lens evidence','- Page: /checkout','- Viewport: 1280×800','- Browser: Chrome','- Release: 1.2.3','- Element: #pay','- Text: Pay now','![Lens screenshot](https://ent.test/api/attachments/shot)','members only'])assert.ok(text.includes(expected),expected);
 assert.equal(text.includes('api/lens/replay'),false);
 const posted=lensEvidenceText({pagePath:'/checkout',viewport:'1280×800',browser:'Chrome',release:null,selector:'#pay',elementText:null,screenshotUrl:'https://ent.test/api/attachments/shot?lens=selection',postUrl:'https://ent.test/pulse-playground/items/capture',replay:true});assert.ok(posted.includes('![Lens screenshot](https://ent.test/api/attachments/shot?lens=selection)'),'the delivered image is the selected element');assert.ok(posted.includes('members only): https://ent.test/pulse-playground/items/capture'),'the replay line names the post where members watch it');
 const bare=lensEvidenceText({pagePath:'/pricing',viewport:'390×844',browser:null,release:null,selector:null,elementText:null,screenshotUrl:null,replay:false});
 assert.equal(bare.includes('![Lens screenshot]'),false);assert.equal(bare.includes('Browser'),false);assert.equal(bare.includes('members only'),false);
});
