import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {gzipSync,gunzipSync} from 'node:zlib';
import {ServiceError} from '../src/server/result';
import {recorderVersion,maskingProfile,replayCompressedLimit} from '../src/lens/replay-privacy';

test('upload route enforces origin, type, flags, actor scope, caps and stores only scrubbed gzip',async()=>{
  const wid='00000000-0000-4000-8000-000000000001',bid='00000000-0000-4000-8000-000000000002';
  const fixture={flag:true,settings:{enabled:true,replay:true},rows:[] as Record<string,unknown>[],objects:new Map<string,Buffer>(),rates:[] as unknown[][],expired:[] as {expiresAt:Date}[],insertFail:false,putFail:false,ServiceError,wid};
  const output=await build({entryPoints:['src/app/api/lens/replay/route.ts'],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',plugins:[{name:'boundaries',setup(b){
    b.onResolve({filter:/^(server-only|@\/server\/(features|db\/client|feedback-access|rate-limit|read-budget|storage))$/},a=>({path:a.path,namespace:'fixture'}));
    b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:a.path==='server-only'?'':a.path.endsWith('/features')?`export function requireFeature(){if(!fixture.flag)throw new fixture.ServiceError('forbidden','Disabled')}`:a.path.endsWith('/feedback-access')?`export async function requireBoard(wid){if(wid!==fixture.wid)throw new fixture.ServiceError('forbidden','Wrong workspace')}export async function feedbackActor(wid,token){if(wid!==fixture.wid||token!=='actor-token')throw new fixture.ServiceError('forbidden','Wrong actor');return {user:null,guestId:'guest-a'}}`:a.path.endsWith('/rate-limit')?'export async function consumeRateLimit(...args){fixture.rates.push(args)}':a.path.endsWith('/read-budget')?'export async function limitFeedbackReadRequest(){}':a.path.endsWith('/storage')?'export async function putReplay(key,bytes){fixture.objects.set(key,bytes);if(fixture.putFail)throw Error("Upload timeout")}export async function deleteImage(key){fixture.objects.delete(key)}':`const db={select:()=>({from:()=>({where:()=>({limit:async()=>[fixture.settings],for:async()=>[fixture.settings]})})}),insert:()=>({values:async row=>{if(fixture.insertFail)throw Error('DB unavailable');fixture.rows.push(row)}}),update:()=>({set:value=>({where:async()=>fixture.expired.push(value)})}),transaction:async fn=>fn(db)};export const getDb=()=>db;`}));
  }}]});
  const compiled={exports:{}};new Function('require','module','exports','fixture',output.outputFiles[0].text)(createRequire(import.meta.url),compiled,compiled.exports,fixture);
  const route=compiled.exports as {POST:(request:Request)=>Promise<Response>;GET?:unknown};
  const canary='PRIVATE_UPLOAD_CANARY';
  const events=[{type:4,timestamp:1000,data:{width:800,height:600,href:'https://example.test/?token='+canary}},{type:2,timestamp:1001,data:{initialOffset:{top:0,left:0},node:{type:0,id:1,childNodes:[{type:2,id:2,tagName:'div',attributes:{'data-secret':canary},childNodes:[{type:3,id:3,textContent:'Checkout fails on the pay button'},{type:3,id:9,textContent:'password='+canary}]}]}}},{type:5,timestamp:1002,data:{tag:'ent:report',payload:{}}}];
  function request({origin='https://ent.test',workspaceId=wid,type='application/gzip',bytes=gzipSync(JSON.stringify(events))}={}){
    const form=new FormData();form.set('workspaceId',workspaceId);form.set('boardId',bid);form.set('guestToken','actor-token');form.set('recorderVersion',recorderVersion);form.set('maskingProfile',maskingProfile);form.set('file',new Blob([new Uint8Array(bytes)],{type}),'replay.json.gz');
    return new Request('https://ent.test/api/lens/replay',{method:'POST',headers:{origin},body:form});
  }
  const response=await route.POST(request());assert.equal(response.status,200);const result=await response.json();
  assert.match(result.data.id,/^[0-9a-f-]{36}$/);assert.equal(fixture.rows.length,1);
  const row=fixture.rows[0];assert.equal(row.workspaceId,wid);assert.equal(row.status,'pending');assert.equal(row.guestActorId,'guest-a');assert.equal(row.recorderVersion,recorderVersion);assert.equal(row.maskingProfile,maskingProfile);
  assert.match(row.objectKey as string,new RegExp('^lens/'+wid+'/[0-9a-f-]+\\.json\\.gz$'));
  const storedText=gunzipSync(fixture.objects.get(row.objectKey as string)!).toString();assert.equal(storedText.includes(canary),false);assert.equal(storedText.includes('Checkout fails on the pay button'),true);assert.equal(storedText.includes('password=********'),true,'a credential value is the only thing masked');
  assert.ok(fixture.rates.some(rate=>rate[0]==='lens-replay:'+wid+':guest-a'&&rate[1]===6&&rate[2]===60));
  assert.equal(route.GET,undefined,'no replay read endpoint exists before Phase 4');
  for(const invalid of [request({origin:'https://evil.test'}),request({origin:'not-a-url'}),request({workspaceId:'00000000-0000-4000-8000-000000000009'}),request({type:'application/json'}),request({bytes:Buffer.alloc(replayCompressedLimit+1)}),request({bytes:Buffer.from('not gzip')})])assert.notEqual((await route.POST(invalid)).status,200);
  fixture.flag=false;assert.equal((await route.POST(request())).status,403);fixture.flag=true;
  fixture.settings.replay=false;assert.equal((await route.POST(request())).status,403);fixture.settings.replay=true;
  assert.equal(fixture.rows.length,1);assert.equal(fixture.objects.size,1);
  fixture.insertFail=true;assert.equal((await route.POST(request())).status,500);assert.equal(fixture.objects.size,1,'failed reservation never writes an object');
  fixture.insertFail=false;fixture.putFail=true;assert.equal((await route.POST(request())).status,500);assert.equal(fixture.objects.size,1);assert.equal(fixture.rows.length,2);assert.equal(fixture.expired.length,1);assert.ok(fixture.expired[0].expiresAt<=new Date(),'failed upload remains tracked for cleanup');
});
