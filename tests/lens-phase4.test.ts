import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {PgDialect} from 'drizzle-orm/pg-core';
import type {SQL} from 'drizzle-orm';
import type {Queryable} from '../src/server/db/client';
import {ServiceError} from '../src/server/result';
import {lensCursorIdentity,lensCursorPalette} from '../src/lib/lens-cursor';
import {findReadableLensReplay} from '../src/server/lens/replay-read';
import {deleteFeedbackLensData} from '../src/server/lens/deletion';

test('cursor labels and colours are stable without revealing email addresses',()=>{
 assert.equal(lensCursorPalette.length,8);
 assert.equal(new Set(lensCursorPalette).size,8);
 assert.deepEqual(Array.from({length:8},(_,index)=>lensCursorIdentity(null,index.toString(16).padStart(4,'0'),null,null).color),[...lensCursorPalette]);
 const first=lensCursorIdentity('Jane','abcd','jane@example.test',null);
 assert.deepEqual(first,lensCursorIdentity('Jane','abcd','jane@example.test',null));
 assert.ok(lensCursorPalette.includes(first.color));assert.equal(first.label,'Jane');assert.equal(first.email,'j***@e***');
 assert.equal(lensCursorIdentity(null,'abcd',null,null).label,'Visitor abcd');
 const typed=lensCursorIdentity('jane@example.test','abcd',null,null);
 assert.equal(typed.label,'j***@e***');assert.equal(typed.color,first.color);
 assert.equal(JSON.stringify(first).includes('jane@example.test'),false);
 assert.equal(lensCursorIdentity('Different name','abcd',null,null).color,first.color);
});

test('replay lookup qualifies all joins and denies pending expired deleted or disabled records',async()=>{
 const dialect=new PgDialect(),predicates:SQL[]=[],joins:SQL[]=[];
 let rows=[{key:'lens/workspace-a/replay-a.json.gz',bytes:100}];
 const query={innerJoin:(_table:unknown,predicate:SQL)=>{joins.push(predicate);return query;},where:(predicate:SQL)=>{predicates.push(predicate);return query;},limit:async()=>rows};
 const db={select:()=>({from:()=>query})} as unknown as Queryable;
 assert.ok(await findReadableLensReplay(db,'workspace-a','replay-a'));
 const sql=dialect.sqlToQuery(predicates[0]);
 assert.deepEqual(sql.params.slice(0,3),['workspace-a','replay-a','linked']);
 for(const column of ['expires_at','deleted_at','merged_into_id'])assert.ok(sql.sql.includes(column));
 assert.equal(sql.params.filter(value=>typeof value==='string'&&/^\d{4}-/.test(value)).length,2);
 for(const join of joins)assert.match(dialect.sqlToQuery(join).sql,/workspace_id/);
 assert.ok(joins.some(join=>dialect.sqlToQuery(join).sql.includes('replay_enabled')));
 rows=[{key:'lens/workspace-b/replay-a.json.gz',bytes:100}];assert.equal(await findReadableLensReplay(db,'workspace-a','replay-a'),null);
 rows=[];assert.equal(await findReadableLensReplay(db,'workspace-a','replay-a'),null);
});

test('private replay proxy authenticates and authorizes before storage and never logs contents',async()=>{
 const wid='00000000-0000-4000-8000-000000000001',id='00000000-0000-4000-8000-000000000002';
 const fixture={ServiceError,flag:true,user:true,member:true,readable:true,reads:0,lookups:0,logs:[] as unknown[][],wid,bytes:Buffer.from('private-gzip-fixture')};
 const output=await build({entryPoints:['src/app/api/lens/replay/[id]/route.ts'],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',plugins:[{name:'boundaries',setup(b){
  b.onResolve({filter:/^(server-only|@\/server\/(features|auth|services\/access|rate-limit|db\/client|storage|lens\/replay-read))$/},a=>({path:a.path,namespace:'fixture'}));
  b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:a.path==='server-only'?'':a.path.endsWith('/features')?`export function requireFeature(){if(!fixture.flag)throw new fixture.ServiceError('forbidden','Disabled')}`:a.path.endsWith('/auth')?`export async function requireAppUser(){if(!fixture.user)throw new fixture.ServiceError('unauthenticated','Sign in');return {id:'member-a'}}`:a.path.endsWith('/access')?`export async function requireWorkspaceRole(db,args){if(!fixture.member||args.workspaceId!==fixture.wid||args.minimumRole!=='member')throw new fixture.ServiceError('forbidden','Not a member')}`:a.path.endsWith('/rate-limit')?'export async function consumeRateLimit(){}':a.path.endsWith('/client')?'export const getDb=()=>({});':a.path.endsWith('/replay-read')?`export async function findReadableLensReplay(){fixture.lookups++;return fixture.readable?{key:'private-key',bytes:fixture.bytes.length}:null}`:`export async function getReplay(){fixture.reads++;return fixture.bytes}` }));
 }}]});
 const compiled={exports:{}};new Function('require','module','exports','fixture','console',output.outputFiles[0].text)(createRequire(import.meta.url),compiled,compiled.exports,fixture,{info:(...args:unknown[])=>fixture.logs.push(args),error:()=>{}});
 const route=compiled.exports as {GET:(request:Request,context:{params:Promise<{id:string}>})=>Promise<Response>};
 const request=(workspace=wid)=>route.GET(new Request('https://ent.test/api/lens/replay/'+id+'?workspace='+workspace),{params:Promise.resolve({id})});
 fixture.user=false;assert.equal((await request()).status,401);fixture.user=true;
 fixture.member=false;assert.equal((await request()).status,403);fixture.member=true;
 assert.equal((await request('00000000-0000-4000-8000-000000000009')).status,403);
 fixture.flag=false;assert.equal((await request()).status,403);fixture.flag=true;
 assert.equal(fixture.reads,0);assert.equal(fixture.lookups,0);
 fixture.readable=false;const missing=await request();assert.equal(missing.status,404);assert.equal(fixture.reads,0);fixture.readable=true;
 const response=await request();assert.equal(response.status,200);assert.deepEqual(Buffer.from(await response.arrayBuffer()),fixture.bytes);
 assert.equal(response.headers.get('Cache-Control'),'no-store');assert.equal(missing.headers.get('Cache-Control'),'no-store');assert.equal(response.headers.get('X-Content-Type-Options'),'nosniff');assert.equal(response.headers.get('Content-Encoding'),null);
 assert.match(response.headers.get('Content-Security-Policy')!,/sandbox/);assert.equal(fixture.logs.length,1);
 const text=JSON.stringify(fixture.logs);assert.ok(text.includes(id));assert.ok(text.includes('member-a'));assert.equal(text.includes('private-gzip-fixture'),false);assert.equal(text.includes('private-key'),false);
});

test('report deletion queues keys before cascading metadata and clears only Lens identity copies',async()=>{
 const dialect=new PgDialect(),operations:string[]=[],predicates:SQL[]=[],queued:unknown[]=[];
 let selections=[[{id:'report-a',key:'lens/workspace-a/image.webp'}],[{key:'lens/workspace-a/replay.json.gz'}]];
 const db={select:()=>({from:()=>({where:(predicate:SQL)=>{predicates.push(predicate);const query={orderBy:()=>query,for:async()=>selections.shift()??[]};return query;}})}),insert:()=>({values:async(values:unknown[])=>{operations.push('queue');queued.push(...values);}}),update:()=>({set:(value:unknown)=>{assert.deepEqual(value,{guestName:null,guestEmail:null});return {where:async(predicate:SQL)=>{predicates.push(predicate);operations.push('identity');}};}}),delete:()=>({where:async(predicate:SQL)=>{predicates.push(predicate);operations.push('delete');}})} as unknown as Queryable;
 assert.equal(await deleteFeedbackLensData(db,'workspace-a','feedback-a'),2);
 assert.equal(operations[0],'queue');assert.equal(operations.at(-1),'delete');assert.ok(operations.includes('identity'));
 assert.deepEqual(queued,[{type:'workspace_file_cleanup',payload:{storageKey:'lens/workspace-a/image.webp'}},{type:'workspace_file_cleanup',payload:{storageKey:'lens/workspace-a/replay.json.gz'}}]);
 for(const predicate of predicates)assert.equal(dialect.sqlToQuery(predicate).params[0],'workspace-a');
 selections=[[]];operations.length=0;assert.equal(await deleteFeedbackLensData(db,'workspace-a','normal-feedback'),0);assert.deepEqual(operations,[]);
 const workspace=await readFile('src/server/actions/workspaces.ts','utf8');
 assert.ok(workspace.indexOf('lensReplays.objectKey')<workspace.indexOf('tx.delete(workspaces)'));
 assert.ok(workspace.indexOf('lensReports.screenshotKey')<workspace.indexOf('tx.delete(workspaces)'));
 assert.match(workspace,/payload:\{storageKey\}/);
});

test('expired report names are erased even when storage deletion fails',async()=>{
 const fixture={updates:[] as {value:unknown;predicate:SQL}[],deleted:0,storageCalls:0};
 const output=await build({entryPoints:['src/server/attachment-cleanup.ts'],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',plugins:[{name:'boundaries',setup(b){
  b.onResolve({filter:/^(server-only|@\/server\/(db\/client|storage|env))$/},a=>({path:a.path,namespace:'fixture'}));
  b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:a.path==='server-only'?'':a.path.endsWith('/storage')?`export async function deleteImage(){fixture.storageCalls++;if(fixture.updates.length!==2)throw Error('Identity was not cleared');throw Error('R2 unavailable')}`:a.path.endsWith('/env')?'export const getServerEnv=()=>({});':`const db={transaction:async fn=>fn({select:()=>({from:()=>({where:()=>({orderBy:()=>({limit:()=>({for:async()=>[{id:'report-a',feedbackId:'feedback-a',workspaceId:'workspace-a',screenshotKey:'lens/workspace-a/image.webp'}]})})})})})}),select:()=>({from:()=>({where:async()=>[{id:'replay-a',key:'lens/workspace-a/replay.json.gz'}]})}),update:()=>({set:value=>({where:async predicate=>fixture.updates.push({value,predicate})})}),delete:()=>({where:async()=>fixture.deleted++})};export const getDb=()=>db;`}));
 }}]});
 const compiled={exports:{}};new Function('require','module','exports','fixture',output.outputFiles[0].text)(createRequire(import.meta.url),compiled,compiled.exports,fixture);
 const api=compiled.exports as {cleanExpiredLensReports:(limit:number)=>Promise<unknown>};
 assert.deepEqual(await api.cleanExpiredLensReports(1),{deleted:0,failed:1});assert.equal(fixture.storageCalls,1);assert.equal(fixture.deleted,0,'keys must survive R2 failure');
 assert.deepEqual(fixture.updates.map(update=>update.value),[{guestName:null,guestEmail:null},{reporterName:null,visitorLabel:null}]);
 for(const update of fixture.updates)assert.equal(new PgDialect().sqlToQuery(update.predicate).params[0],'workspace-a');
});

test('durable file cleanup retains the key on provider failure and removes it only after success',async()=>{
 const fixture={fail:true,deleted:0,retries:0,key:'lens/workspace-a/replay.json.gz',calls:[] as string[]};
 const output=await build({entryPoints:['src/server/workspace-cleanup.ts'],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',plugins:[{name:'boundaries',setup(b){
  b.onResolve({filter:/^(server-only|@\/server\/(db\/client|storage))$/},a=>({path:a.path,namespace:'fixture'}));
  b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:a.path==='server-only'?'':a.path.endsWith('/storage')?`export async function deleteImage(key){fixture.calls.push(key);if(fixture.fail)throw Error('R2 unavailable')}`:`const db={select:()=>({from:()=>({where:()=>({orderBy:()=>({limit:()=>({for:async()=>fixture.deleted?[]:[{id:'cleanup-a',payload:{storageKey:fixture.key}}]})})})})}),update:()=>({set:()=>({where:async()=>fixture.retries++})}),delete:()=>({where:async()=>fixture.deleted++}),transaction:async fn=>fn(db)};export const getDb=()=>db;`}));
 }}]});
 const compiled={exports:{}};new Function('require','module','exports','fixture',output.outputFiles[0].text)(createRequire(import.meta.url),compiled,compiled.exports,fixture);
 const api=compiled.exports as {cleanDeletedWorkspaceFiles:(limit:number)=>Promise<unknown>};
 assert.deepEqual(await api.cleanDeletedWorkspaceFiles(1),{deleted:0,failed:1});assert.equal(fixture.deleted,0);assert.equal(fixture.retries,1);
 fixture.fail=false;assert.deepEqual(await api.cleanDeletedWorkspaceFiles(1),{deleted:1,failed:0});assert.equal(fixture.deleted,1);assert.deepEqual(fixture.calls,[fixture.key,fixture.key]);
});
