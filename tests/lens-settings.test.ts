import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';

test('Lens stores reporter names only when workspace widget name collection is enabled',async()=>{
 const fixture={rows:[] as Record<string,unknown>[],widget:undefined as {details:string;collectName:boolean}|undefined,settings:{enabled:true,screenshotEnabled:true,consoleEnabled:true,networkEnabled:true,retentionDays:90,updatedAt:new Date()}};
 const output=await build({entryPoints:['src/server/actions/lens.ts'],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',plugins:[{name:'boundaries',setup(b){
  b.onResolve({filter:/^(server-only|@\/server\/)/},a=>{if(['/db/schema','/lens/reports','/lens/config','/result'].some(suffix=>a.path.endsWith(suffix)))return;return {path:a.path,namespace:'fixture'};});
  b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:a.path==='server-only'?'':a.path.endsWith('/db/client')?`const db={select:()=>({from:table=>({where:()=>({limit:async()=>table[Symbol.for('drizzle:Name')]==='widget_settings'?(fixture.widget?[fixture.widget]:[]):[fixture.settings],for:async()=>[fixture.settings]})})}),transaction:async fn=>fn(db),insert:()=>({values:value=>{fixture.rows.push(value);return {returning:async()=>[{id:'00000000-0000-4000-8000-000000000003',expiresAt:new Date(Date.now()+86400000)}]}}})};export const getDb=()=>db;`:`export const requireFeature=()=>{};export const requireAppUser=async()=>({id:'member'});export const requireWorkspaceRole=async()=>{};export const linkAttachments=async()=>{};export const sanitizeImage=async()=>{throw Error('No screenshot expected')};export const putImage=async()=>{};export const deleteImage=async()=>{};export const publishActivity=async()=>{};export const feedbackActor=async()=>({user:null,guestId:'guest-a',token:'visitor-token'});export const requireBoard=async()=>{};export const wakeMaintenance=()=>{};export const consumeRateLimit=async()=>{};export const limitFeedbackReadRequest=async()=>{};export const linkLensReplay=async()=>{};`}));
 }}]});
 const compiled={exports:{}};new Function('require','module','exports','fixture',output.outputFiles[0].text)(createRequire(import.meta.url),compiled,compiled.exports,fixture);
 const api=compiled.exports as {createLensReportAction:(wid:string,input:unknown)=>Promise<{ok:boolean}>};
 for(const widget of [{details:'optional',collectName:true},{details:'required',collectName:true},{details:'none',collectName:true},{details:'optional',collectName:false},undefined]){
  fixture.widget=widget;fixture.rows=[];
  assert.equal((await api.createLensReportAction('00000000-0000-4000-8000-000000000001',{boardId:'00000000-0000-4000-8000-000000000002',title:'Checkout is broken',description:'The checkout button does nothing.',name:'Nonso',pageUrl:'https://example.test/checkout',viewport:{width:1280,height:800}})).ok,true);
  const expected=widget?.details!=='none'&&widget?.collectName?'Nonso':null;
  assert.equal(fixture.rows[0].guestName,expected);assert.equal(fixture.rows[1].reporterName,expected);
 }
});

test('Lens controls live under Widget settings with a legacy URL redirect',async()=>{
 const [widget,settings,route]=await Promise.all(['src/components/feedback/widget-settings-view.tsx','src/components/feedback/dashboard-settings.tsx','src/app/dashboard/settings/lens/page.tsx'].map(path=>readFile(path,'utf8')));
 assert.ok(widget.includes('<LensSettingsFields value={current.lens}'));assert.ok(widget.includes('id="lens"'),'the legacy deep link still resolves');assert.equal(widget.includes('Save Lens settings'),false,'Lens saves with the page');assert.equal(widget.includes('loadLensSettingsAction'),false,'Lens loads with the page');assert.ok(widget.includes('Save changes'));
 assert.equal(settings.includes('id:"lens",label:"Lens"'),false);
 assert.ok(route.includes("redirect('/dashboard/settings/widget#lens')"));
});

test('Lens form hides and omits names when widget settings opt out',async()=>{
 const fixture={widgetSettings:undefined as {details:string;name:boolean}|undefined,index:0,sent:undefined as Record<string,unknown>|undefined};
 const output=await build({entryPoints:['src/components/feedback/lens-report.tsx'],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',plugins:[{name:'form-boundaries',setup(b){
  b.onResolve({filter:/^(react$|@\/)/},a=>({path:a.path,namespace:'form-fixture'}));
  b.onLoad({filter:/.*/,namespace:'form-fixture'},a=>({contents:a.path==='react'?`export const useState=initial=>{const states=['captured',{pageUrl:'https://example.test',viewport:{width:800,height:600},consoleErrors:[],networkFailures:[]},'Checkout is broken','','Nonso'];const i=fixture.index++;return [i<states.length?states[i]:initial,()=>{}]};export const useEffect=()=>{};export const useRef=()=>({current:undefined});`:a.path.endsWith('/project-provider')?`export const useProject=()=>({project:{id:'workspace'},activeBoard:{id:'board'},widgetSettings:fixture.widgetSettings});`:a.path.endsWith('/actions/lens')?`export const createLensReportAction=async(wid,value)=>{fixture.sent=value;return {ok:true}};export const loadLensCaptureConfigAction=async()=>({ok:false});`:`export const Button='button',Field='div',FieldLabel='label',ErrorNotice='div',Input='input',CameraIcon='i',CheckIcon='i',XIcon='i';export const validCapture=()=>true;export const visitorToken=()=>'';export const compressReplay=()=>{};export const requestHostReplay=()=>{};export const maskingProfile='',recorderVersion='';`}));
 }}]});
 const compiled={exports:{}};new Function('require','module','exports','fixture',output.outputFiles[0].text)(createRequire(import.meta.url),compiled,compiled.exports,fixture);
 const api=compiled.exports as {LensReport:(props:{onDone:()=>void})=>{props:{children:unknown;onSubmit:(event:{preventDefault:()=>void})=>Promise<void>}}};
 for(const widget of [{details:'optional',name:true},{details:'none',name:true},{details:'optional',name:false},undefined]){
  fixture.widgetSettings=widget;fixture.index=0;fixture.sent=undefined;
  const form=api.LensReport({onDone:()=>{}});
  const visible=JSON.stringify(form.props.children).includes('lens-name');
  const enabled=widget?.details!=='none'&&Boolean(widget?.name);
  assert.equal(visible,enabled);
  if(enabled)assert.ok(JSON.stringify(form.props.children).includes('Your name will be public'));
  await form.props.onSubmit({preventDefault:()=>{}});
  const sent=fixture.sent as Record<string,unknown>|undefined;
  assert.equal(sent?.name,enabled?'Nonso':undefined);
 }
});
