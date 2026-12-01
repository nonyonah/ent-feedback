import test from 'node:test';
import assert from 'node:assert/strict';
import {publishMaintenanceWake} from '../src/lib/maintenance-publisher';
test('publisher is optional and never sends without configuration',async()=>{
 let calls=0;assert.equal(await publishMaintenanceWake('chat',{},async()=>{calls++;return new Response(null,{status:202});}),false);assert.equal(calls,0);
});
test('publisher authenticates a bounded stage-only wake without following redirects',async()=>{
 assert.equal(await publishMaintenanceWake('chat',{MAINTENANCE_ENQUEUE_URL:'https://worker.example/enqueue',MAINTENANCE_ENQUEUE_TOKEN:'x'.repeat(32)},async(url,init)=>{
  assert.equal(String(url),'https://worker.example/enqueue');assert.equal(init?.redirect,'error');assert.ok(init?.signal);assert.deepEqual(JSON.parse(String(init?.body)),{stage:'chat'});assert.equal(new Headers(init?.headers).get('authorization'),'Bearer '+'x'.repeat(32));return new Response(null,{status:202});
 }),true);
});
test('failed publication never throws into a committed product action',async()=>{
 const env={MAINTENANCE_ENQUEUE_URL:'https://worker.example/enqueue',MAINTENANCE_ENQUEUE_TOKEN:'x'.repeat(32)};
 assert.equal(await publishMaintenanceWake('chat',env,async()=>{throw Error('offline');}),false);
 assert.equal(await publishMaintenanceWake('chat',env,async()=>new Response(null,{status:503})),false);
 assert.equal(await publishMaintenanceWake('chat',{...env,MAINTENANCE_ENQUEUE_URL:'http://worker.example/enqueue'}),false);
});
