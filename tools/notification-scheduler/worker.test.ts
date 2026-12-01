import test from 'node:test';
import assert from 'node:assert/strict';
import {scheduled,queue,enqueue,callStage,stagesFor,type SchedulerEnv} from './src/worker';
function fixture(){
 const sent:unknown[]=[],batches:unknown[]=[];
 const env={ENABLED:'true',APP_ORIGIN:'https://ent.example',CRON_SECRET:'c'.repeat(32),ENQUEUE_TOKEN:'e'.repeat(32),JOBS:{send:async(...args:unknown[])=>{sent.push(args);},sendBatch:async(value:unknown)=>{batches.push(value);}}} as unknown as SchedulerEnv;
 return {env,sent,batches};
}
test('the half-hourly trigger always drains delivery and adds work only at its own hour',async()=>{
 const sweep=stagesFor(new Date('2026-12-08T03:00:00Z')),tuesday=stagesFor(new Date('2026-12-08T02:00:00Z')),monday=stagesFor(new Date('2026-12-07T02:00:00Z'));
 assert.deepEqual(sweep.filter(item=>['notifications','chat','integrations','roadmap','trial'].includes(item)).length,5);
 for(const stage of ['lifecycleQueue','prepaidQueue','cleanup','workspaceFiles','chatUploads'])assert.ok(sweep.includes(stage));
 assert.ok(!tuesday.includes('weekly'));assert.ok(monday.includes('weekly'));
 assert.ok(stagesFor(new Date('2026-12-08T01:00:00Z')).includes('classification'));
 assert.ok(!stagesFor(new Date('2026-12-08T01:30:00Z')).includes('classification'));
});
test('cron is inert when disabled and refuses a schedule it was not deployed with',async()=>{
 const {env,batches}=fixture();const controller={cron:'*/30 * * * *',scheduledTime:Date.parse('2026-12-08T03:00:00Z')};
 await scheduled(controller,{...env,ENABLED:'false'});assert.equal(batches.length,0);
 await scheduled(controller,env);assert.ok(JSON.stringify(batches).includes('notifications'));assert.ok(JSON.stringify(batches).includes('workspaceFiles'));
 await assert.rejects(scheduled({...controller,cron:'0 3 * * *'},env));
});
test('stage requests are authenticated, bounded, and reject false success',async()=>{
 const {env}=fixture();
 await callStage(env,{stage:'chat'},async(url,init)=>{assert.equal(String(url),'https://ent.example/api/internal/notification-jobs');assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer '+env.CRON_SECRET);assert.equal(init?.redirect,'error');assert.deepEqual(JSON.parse(String(init?.body)),{stage:'chat'});return Response.json({stage:'chat',retryAfterSeconds:null});});
 await assert.rejects(callStage(env,{stage:'chat'},async()=>Response.json({ok:true})));
 await assert.rejects(callStage(env,{stage:'chat'},async()=>new Response(null,{status:503})));
 await callStage(env,{stage:'changelog',hops:2},async(url,init)=>{assert.deepEqual(JSON.parse(String(init?.body)),{stage:'changelog'});return Response.json({stage:'changelog',retryAfterSeconds:null});});
});
test('queue schedules database retry before acknowledging and retries transport failure',async()=>{
 const {env,sent}=fixture();let ack=0,retry=0;
 const batch={messages:[{body:{stage:'chat'},ack:()=>ack++,retry:()=>retry++}]} as unknown as MessageBatch<{stage:string}>;
 await queue(batch,env,async()=>Response.json({stage:'chat',retryAfterSeconds:90}));assert.equal(ack,1);assert.deepEqual(sent,[[{stage:'chat'},{delaySeconds:90}]]);
 await queue(batch,env,async()=>new Response(null,{status:503}));assert.equal(retry,1);assert.equal(ack,1);
});
test('a successor wake is queued only when it beats the next run and the chain still has hops',async()=>{
 const {env,sent}=fixture();let ack=0,retry=0;
 const message=(stage:string)=>({body:{stage},ack:()=>ack++,retry:()=>retry++});
 const at=(iso:string)=>new Date(iso);
 await queue({messages:[message('trial')]},env,async()=>Response.json({stage:'trial',retryAfterSeconds:3600}),at('2026-12-08T03:00:00Z'));assert.deepEqual(sent,[]);
 await queue({messages:[message('trial')]},env,async()=>Response.json({stage:'trial',retryAfterSeconds:1799}),at('2026-12-08T03:00:00Z'));assert.deepEqual(sent.at(-1),[{stage:'trial'},{delaySeconds:1799}]);
 await queue({messages:[message('changelog')]},env,async()=>Response.json({stage:'changelog',retryAfterSeconds:39600}),at('2026-12-08T03:00:00Z'));assert.deepEqual(sent.at(-1),[{stage:'changelog',hops:1},{delaySeconds:39600}]);
 assert.equal(sent.length,2);
 await queue({messages:[{body:{stage:'changelog',hops:1},ack:()=>ack++,retry:()=>retry++}]},env,async()=>Response.json({stage:'changelog',retryAfterSeconds:43200}),at('2026-12-08T15:00:00Z'));assert.equal(sent.length,2);
 await queue({messages:[{body:{stage:'weekly',hops:3},ack:()=>ack++,retry:()=>retry++}]},env,async()=>Response.json({stage:'weekly',retryAfterSeconds:3600}),at('2026-12-07T02:00:00Z'));assert.equal(sent.length,2);
 await queue({messages:[{body:{stage:'classification',hops:3},ack:()=>ack++,retry:()=>retry++}]},env,async()=>Response.json({stage:'classification',retryAfterSeconds:30}),at('2026-12-08T03:00:00Z'));assert.deepEqual(sent.at(-1),[{stage:'classification',hops:3},{delaySeconds:30}]);
 assert.equal(ack,6);assert.equal(retry,0);
});
test('enqueue rejects missing auth and unknown stages without publishing',async()=>{
 const {env,sent}=fixture();
 assert.equal((await enqueue(new Request('https://worker.example/enqueue',{method:'POST',body:'{}'}),env)).status,401);
 const request=(body:string)=>new Request('https://worker.example/enqueue',{method:'POST',headers:{Authorization:'Bearer '+env.ENQUEUE_TOKEN},body});
 assert.equal((await enqueue(request('{"stage":"unknown"}'),env)).status,400);
 assert.equal((await enqueue(request('{"stage":"chat"}'),env)).status,202);assert.equal(sent.length,1);
});
