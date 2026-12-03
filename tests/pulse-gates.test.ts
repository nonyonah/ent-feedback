import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {PgDialect} from 'drizzle-orm/pg-core';
import type {SQL} from 'drizzle-orm';

const dialect=new PgDialect();

async function load(entry:string,fixture:Record<string,unknown>,boundaries:Record<string,string>){
  const output=await build({entryPoints:[entry],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',plugins:[{name:'gate-boundaries',setup(b){
    b.onResolve({filter:/^(server-only|@\/|\.\/)/},args=>args.path in boundaries?{path:args.path,namespace:'fixture'}:undefined);
    b.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:args.path==='server-only'?'':boundaries[args.path],loader:'js'}));
  }}]});
  const compiled={exports:{} as Record<string,unknown>};
  new Function('require','module','exports','fixture',output.outputFiles[0].text)(createRequire(import.meta.url),compiled,compiled.exports,fixture);
  return compiled.exports as Record<string,unknown>;
}

// A thenable query stub: awaiting it resolves the queued rows, and every chained call returns it again.
const querySource=`const query=value=>{const result={orderBy:()=>result,limit:()=>result,then:resolve=>Promise.resolve(value).then(resolve)};return result};`;

test('revoking Pulse consent mid-run stops the next embedding batch',async()=>{
  const fixture={allowed:0,embeds:[] as string[][],inserts:[] as unknown[],deletes:[] as SQL[],posts:Array.from({length:65},(_,index)=>({id:'post-'+index,title:'Title '+index,body:'Body '+index}))};
  const embeddings=await load('src/server/pulse/embeddings.ts',fixture,{
    '@/server/db/client':`export const getDb=()=>{${querySource}const rows=[fixture.posts,[]];return {select:()=>({from:()=>({where:()=>query(rows.shift())})}),insert:()=>({values:values=>{fixture.inserts.push(...values);return {onConflictDoUpdate:async()=>{}}}}),delete:()=>({where:async predicate=>{fixture.deletes.push(predicate)}})};};`,
    '@/server/env':`export const getServerEnv=()=>({AI_EMBEDDING_MODEL:'fixture'});`,
    '@/server/ai/embeddings':`export async function embedTexts(texts){fixture.embeds.push(texts);return texts.map(()=>new Array(1536).fill(0));}`,
    './access':`export async function pulseAllowed(){fixture.allowed++;return fixture.allowed===1;}`,
  });
  const refresh=embeddings.refreshPulseEmbeddings as unknown as (workspaceId:string)=>Promise<number>;
  assert.equal(await refresh('workspace'),32,'only the first batch is embedded before consent is rechecked');
  assert.deepEqual(fixture.embeds.map(batch=>batch.length),[32]);
  assert.equal(fixture.inserts.length,32);
  assert.equal(fixture.deletes.length,0,'an aborted run leaves stored vectors untouched');
  assert.equal(fixture.allowed,2,'consent is rechecked before the second batch');
});

test('an embedding run rechecks consent before its first batch too',async()=>{
  const fixture={allowed:0,embeds:[] as string[][],inserts:[] as unknown[],deletes:[] as SQL[],posts:[{id:'post-0',title:'Title',body:'Body'}]};
  const embeddings=await load('src/server/pulse/embeddings.ts',fixture,{
    '@/server/db/client':`export const getDb=()=>{${querySource}const rows=[fixture.posts,[]];return {select:()=>({from:()=>({where:()=>query(rows.shift())})}),insert:()=>({values:()=>({onConflictDoUpdate:async()=>{}})}),delete:()=>({where:async()=>{}})};};`,
    '@/server/env':`export const getServerEnv=()=>({AI_EMBEDDING_MODEL:'fixture'});`,
    '@/server/ai/embeddings':`export async function embedTexts(texts){fixture.embeds.push(texts);return texts.map(()=>[]);}`,
    './access':`export async function pulseAllowed(){fixture.allowed++;return false;}`,
  });
  const refresh=embeddings.refreshPulseEmbeddings as unknown as (workspaceId:string)=>Promise<number>;
  assert.equal(await refresh('workspace'),0);
  assert.equal(fixture.embeds.length,0);
  assert.equal(fixture.allowed,1);
});

test('pending digest delivery is off while the global Pulse gate is off',async()=>{
  const fixture={feature:false,checks:0,sends:[] as unknown[],updates:[] as unknown[]};
  const deliver=await load('src/server/pulse/deliver.ts',fixture,{
    '@/lib/features':`export const features={get pulse(){return fixture.feature}};`,
    './access':`export async function pulseAllowed(){fixture.checks++;return true}`,
    '@/server/db/client':`export const getDb=()=>{fixture.updates.push('query');return {};};`,
    '@/server/env':`export const getServerEnv=()=>({});`,
    '@/server/chat/slack':`export async function slackApi(...args){fixture.sends.push(args)}`,
    '@/server/email':`export async function sendPulseDigestEmail(...args){fixture.sends.push(args)}`,
    '@/server/integration-crypto':`export const unseal=()=>({accessToken:'token',channel:'channel'});`,
    '@/server/integrations':`export const secretSchema={parse:value=>value};`,
  });
  const drain=deliver.deliverPendingPulseDigests as unknown as (limit?:number)=>Promise<number>;
  assert.equal(await drain(2),0);
  assert.deepEqual(fixture.updates,[],'the drain never queries or writes while Pulse is off');
  assert.equal(fixture.checks,0);
  assert.equal(fixture.sends.length,0);
});

test('a lapsed workspace is not sent its queued digest and the row is marked failed',async()=>{
  const fixture={feature:true,allowed:false,checks:0,sends:[] as unknown[],updates:[] as {value:Record<string,unknown>;predicate:SQL}[],rows:[{id:'digest-a',workspaceId:'workspace-a'}]};
  const deliver=await load('src/server/pulse/deliver.ts',fixture,{
    '@/lib/features':`export const features={get pulse(){return fixture.feature}};`,
    './access':`export async function pulseAllowed(){fixture.checks++;return fixture.allowed}`,
    '@/server/db/client':`export const getDb=()=>({select:()=>({from:()=>({innerJoin:()=>({where:()=>({orderBy:()=>({limit:async()=>fixture.rows})})})})}),update:()=>({set:value=>({where:predicate=>{fixture.updates.push({value,predicate});return Promise.resolve([])}})}),transaction:async fn=>fn({})});`,
    '@/server/env':`export const getServerEnv=()=>({});`,
    '@/server/chat/slack':`export async function slackApi(...args){fixture.sends.push(args)}`,
    '@/server/email':`export async function sendPulseDigestEmail(...args){fixture.sends.push(args)}`,
    '@/server/integration-crypto':`export const unseal=()=>({accessToken:'token',channel:'channel'});`,
    '@/server/integrations':`export const secretSchema={parse:value=>value};`,
  });
  const drain=deliver.deliverPendingPulseDigests as unknown as (limit?:number)=>Promise<number>;
  assert.equal(await drain(2),0);
  assert.equal(fixture.checks,1);
  assert.equal(fixture.sends.length,0);
  assert.equal(fixture.updates.length,1);
  assert.equal(fixture.updates[0].value.status,'failed');
  const query=dialect.sqlToQuery(fixture.updates[0].predicate);
  assert.deepEqual(query.params.slice(0,3),['workspace-a','digest-a','completed']);
  assert.match(query.sql,/"delivered_at" is null/);
});

test('a completed digest is claimed only while the workspace is still authorized',async()=>{
  const fixture={allowed:false,checks:0,claims:[] as unknown[],emails:[] as unknown[]};
  const deliver=await load('src/server/pulse/deliver.ts',fixture,{
    '@/lib/features':`export const features={get pulse(){return true}};`,
    './access':`export async function pulseAllowed(){fixture.checks++;return fixture.allowed}`,
    '@/server/db/client':`export const getDb=()=>{const tx={select:()=>({from:()=>({where:()=>({for:async()=>[]})})}),update:()=>({set:value=>({where:predicate=>{fixture.claims.push({value,predicate});return {returning:async()=>[]}}})})};return {transaction:async fn=>fn(tx)};};`,
    '@/server/env':`export const getServerEnv=()=>({INTEGRATION_ENCRYPTION_KEY:'fixture',SENDBYTE_API_KEY:'fixture',EMAIL_FROM:'ent@test'});`,
    '@/server/chat/slack':`export async function slackApi(){throw Error('unexpected slack send')}`,
    '@/server/email':`export async function sendPulseDigestEmail(input){fixture.emails.push(input)}`,
    '@/server/integration-crypto':`export const unseal=()=>({accessToken:'token',channel:'channel'});`,
    '@/server/integrations':`export const secretSchema={parse:value=>value};`,
  });
  const send=deliver.deliverPulseDigest as unknown as (workspaceId:string,digestId:string)=>Promise<string>;
  assert.equal(await send('workspace-a','digest-a'),'skipped');
  assert.equal(fixture.checks,1,'delivery rechecks the gate under the claim lock');
  assert.deepEqual(fixture.claims,[],'an unauthorized workspace never claims or sends');
  assert.equal(fixture.emails.length,0);
});

test('the worker reclaims expired running leases before selecting due digests',async()=>{
  const fixture={feature:true,allowed:true,calls:[] as {kind:string;value?:Record<string,unknown>;predicate?:SQL}[],due:[[{id:'job-a',payload:{workspaceId:'00000000-0000-4000-a000-000000000001',digestId:'00000000-0000-4000-a000-000000000002'},attempts:5,maxAttempts:5},{id:'job-b',payload:{workspaceId:'00000000-0000-4000-b000-000000000001',digestId:'00000000-0000-4000-b000-000000000002'},attempts:1,maxAttempts:5}],[{id:'job-a',payload:{workspaceId:'00000000-0000-4000-a000-000000000001',digestId:'00000000-0000-4000-a000-000000000002'},attempts:5,maxAttempts:5}]],deliveries:[] as number[]};
  const job=await load('src/server/pulse/job.ts',fixture,{
    '@/server/db/client':`export const getDb=()=>{const update=()=>({set:value=>({where:predicate=>{fixture.calls.push({kind:'update',value,predicate});const result={returning:async()=>[]};result.then=resolve=>Promise.resolve([]).then(resolve);return result;}})});const select=()=>({from:()=>{const rows=fixture.due.shift()??[];const result={orderBy:()=>result,limit:()=>result,for:async()=>rows,then:resolve=>Promise.resolve(rows).then(resolve)};const where=predicate=>{fixture.calls.push({kind:'select',predicate});return result};return {where};}});const tx={update,select};return {update,select,transaction:async fn=>fn(tx)};};`,
    '@/lib/features':`export const features={get pulse(){return fixture.feature}};`,
    './access':`export async function pulseAllowed(){return fixture.allowed}`,
    '@/server/env':`export const getServerEnv=()=>({});`,
    '@/server/ai/json-completion':`export async function jsonCompletion(){throw Error('unused')}`,
    '@/server/billing/access':`export async function getWorkspaceEntitlements(){return {canPulse:true}};`,
    './data':`export async function refreshPulseClusters(){return []}`,
    './narrative':`export async function generatePulseClusterNarrative(){return {narrative:null,source:'template'}}`,
    './budget':`export const pulseBudgetAllows=()=>true;export const pulseReservation=()=>1;`,
    '@/server/ai/weekly-summary':`export const mondayUtc=now=>new Date('2026-11-30T00:00:00.000Z');export async function generateWeeklySummary(){return {points:[]}}`,
    './deliver':`export async function deliverPendingPulseDigests(limit){fixture.deliveries.push(limit);return 0}export async function deliverPulseDigest(){return 'skipped'}`,
    './embeddings':`export async function refreshPulseEmbeddings(){return 0}`,
  });
  const process=job.processPendingPulseDigests as unknown as (limit?:number)=>Promise<{processed:number}>;
  assert.deepEqual(await process(1),{processed:1});
  assert.deepEqual(fixture.calls.slice(0,4).map(call=>call.kind),['select','update','update','update'],'lease recovery runs inside the claim, before selecting work');
  assert.equal(fixture.calls[1].value?.status,'failed');
  assert.equal(fixture.calls[1].value?.lastError,'Pulse lease expired');
  assert.equal(fixture.calls[2].value?.status,'failed','an exhausted lease also fails its digest so the UI stops saying Preparing');
  const digest=dialect.sqlToQuery(fixture.calls[2].predicate!);
  assert.ok(digest.params.includes('00000000-0000-4000-a000-000000000002'));
  assert.ok(digest.params.includes('00000000-0000-4000-a000-000000000001'));
  assert.equal(fixture.calls[3].value?.status,'pending');
  assert.equal(fixture.calls[3].value?.lockedAt,null);
  const expired=dialect.sqlToQuery(fixture.calls[0].predicate!);
  assert.ok(expired.params.includes('pulse_digest'));
  assert.ok(expired.params.includes('running'));
  const locked=expired.params.find((value):value is string=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(value));
  assert.ok(locked&&Math.abs(Date.now()-600000-new Date(locked).getTime())<60000,'the lease window matches the ten-minute convention');
  assert.equal(fixture.deliveries.length,1,'due work still drains deliveries after processing');
});

test('the worker leaves parked leases alone while the global Pulse gate is off',async()=>{
  const fixture={feature:false,allowed:true,calls:[] as unknown[],due:[] as unknown[][],deliveries:[] as number[]};
  const job=await load('src/server/pulse/job.ts',fixture,{
    '@/server/db/client':`export const getDb=()=>{fixture.calls.push('db');return {transaction:async()=>({})}};`,
    '@/lib/features':`export const features={get pulse(){return fixture.feature}};`,
    './access':`export async function pulseAllowed(){return true}`,
    '@/server/env':`export const getServerEnv=()=>({});`,
    '@/server/ai/json-completion':`export async function jsonCompletion(){throw Error('unused')}`,
    '@/server/billing/access':`export async function getWorkspaceEntitlements(){return {canPulse:true}};`,
    './data':`export async function refreshPulseClusters(){return []}`,
    './narrative':`export async function generatePulseClusterNarrative(){return {narrative:null,source:'template'}}`,
    './budget':`export const pulseBudgetAllows=()=>true;export const pulseReservation=()=>1;`,
    '@/server/ai/weekly-summary':`export const mondayUtc=now=>now;export async function generateWeeklySummary(){return {points:[]}}`,
    './deliver':`export async function deliverPendingPulseDigests(limit){fixture.deliveries.push(limit);return 0}export async function deliverPulseDigest(){return 'skipped'}`,
    './embeddings':`export async function refreshPulseEmbeddings(){return 0}`,
  });
  const process=job.processPendingPulseDigests as unknown as (limit?:number)=>Promise<{processed:number}>;
  assert.deepEqual(await process(1),{processed:0});
  assert.deepEqual(fixture.calls,[]);
  assert.deepEqual(fixture.deliveries,[]);
});
