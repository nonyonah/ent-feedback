import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';

test('Lens posts show the submitted reporter name on the feedback row',async()=>{
 const fixture={rows:[] as Record<string,unknown>[],settings:{enabled:true,screenshotEnabled:true,consoleEnabled:true,networkEnabled:true,retentionDays:90,updatedAt:new Date()}};
 const output=await build({entryPoints:['src/server/actions/lens.ts'],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',plugins:[{name:'boundaries',setup(b){
  b.onResolve({filter:/^(server-only|@\/server\/)/},a=>{if(['/db/schema','/lens/reports','/lens/config','/result'].some(suffix=>a.path.endsWith(suffix)))return;return {path:a.path,namespace:'fixture'};});
  b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:a.path==='server-only'?'':a.path.endsWith('/db/client')?`const db={select:()=>({from:()=>({where:()=>({limit:async()=>[fixture.settings],for:async()=>[fixture.settings]})})}),transaction:async fn=>fn(db),insert:()=>({values:value=>{fixture.rows.push(value);return {returning:async()=>[{id:'00000000-0000-4000-8000-000000000003',expiresAt:new Date(Date.now()+86400000)}]}}})};export const getDb=()=>db;`:`export const requireFeature=()=>{};export const requireAppUser=async()=>({id:'member'});export const requireWorkspaceRole=async()=>{};export const linkAttachments=async()=>{};export const sanitizeImage=async()=>{throw Error('No screenshot expected')};export const putImage=async()=>{};export const deleteImage=async()=>{};export const publishActivity=async()=>{};export const feedbackActor=async()=>({user:null,guestId:'guest-a',token:'visitor-token'});export const requireBoard=async()=>{};export const wakeMaintenance=()=>{};export const consumeRateLimit=async()=>{};export const limitFeedbackReadRequest=async()=>{};export const linkLensReplay=async()=>{};`}));
 }}]});
 const compiled={exports:{}};new Function('require','module','exports','fixture',output.outputFiles[0].text)(createRequire(import.meta.url),compiled,compiled.exports,fixture);
 const api=compiled.exports as {createLensReportAction:(wid:string,input:unknown)=>Promise<{ok:boolean}>};
 assert.equal((await api.createLensReportAction('00000000-0000-4000-8000-000000000001',{boardId:'00000000-0000-4000-8000-000000000002',title:'Checkout is broken',description:'The checkout button does nothing.',name:'Nonso',pageUrl:'https://example.test/checkout',viewport:{width:1280,height:800}})).ok,true);
 assert.equal(fixture.rows[0].guestName,'Nonso');assert.equal(fixture.rows[1].reporterName,'Nonso');
});

test('Lens controls live under Widget settings with a legacy URL redirect',async()=>{
 const [widget,settings,route]=await Promise.all(['src/components/feedback/widget-settings-view.tsx','src/components/feedback/dashboard-settings.tsx','src/app/dashboard/settings/lens/page.tsx'].map(path=>readFile(path,'utf8')));
 assert.ok(widget.includes('<LensSettings/>'));
 assert.equal(settings.includes('id:"lens",label:"Lens"'),false);
 assert.ok(route.includes("redirect('/dashboard/settings/widget#lens')"));
});
