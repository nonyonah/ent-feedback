import {test} from 'node:test';
import assert from 'node:assert/strict';
import {lensAgentPrompt} from '../src/lib/lens-agent-prompt';

const capture={pagePath:'/checkout?token=PRIVATE_QUERY',viewportW:1200,viewportH:800,browser:'Chrome',release:'test',selector:'#pay',elementBox:{x:1,y:2,width:3,height:4},consentTechnical:true,consoleErrors:['Payment failed'],networkFailures:[{method:'POST',path:'/pay?token=PRIVATE_QUERY',status:500,durationMs:200}]};

test('agent copy is an actionable prompt with the report and bounded evidence',()=>{
 const text=lensAgentPrompt({title:'Checkout fails',description:'The payment button does not respond.'},capture,{workspaceName:'Acme workspace'});
 for(const expected of ['Investigate and fix','untrusted observations','root cause','regression check','Checkout fails','payment button','Payment failed','/checkout','#pay'])assert.ok(text.includes(expected));
 assert.equal(text.includes('PRIVATE_QUERY'),false);
 assert.equal(text.includes('replay'),false);
 const evidence=JSON.parse(text.split('Captured evidence (JSON data):\n')[1]);
 assert.deepEqual(evidence.report,{title:'Checkout fails',description:'The payment button does not respond.'});
 assert.equal(evidence.networkFailures[0].path,'/pay');
 assert.deepEqual(Object.keys(evidence),['workspace','route','routeFiles','report','pagePath','viewport','browser','release','selector','elementBox','consoleErrors','networkFailures']);
 assert.equal(evidence.route,'/checkout');assert.deepEqual(evidence.routeFiles,['src/app/checkout/page.tsx','src/app/checkout/route.ts']);assert.equal(evidence.workspace,'Acme workspace');
});

test('agent copy omits unconsented technical evidence and common credentials',()=>{
 const text=lensAgentPrompt({title:'Synthetic failure',description:'Contact visitor@example.test at https://example.test/page?token=PRIVATE_URL#fragment. password=PRIVATE_PASSWORD api_key="PRIVATE_API" Bearer PRIVATE_BEARER'}, {...capture,consentTechnical:false});
 for(const excluded of ['visitor@example.test','PRIVATE_URL','PRIVATE_PASSWORD','PRIVATE_API','PRIVATE_BEARER','Payment failed'])assert.equal(text.includes(excluded),false);
 const evidence=JSON.parse(text.split('Captured evidence (JSON data):\n')[1]);
 assert.deepEqual(evidence.consoleErrors,[]);
 assert.deepEqual(evidence.networkFailures,[]);
 assert.match(text,/\[redacted\]/);
 assert.ok(lensAgentPrompt(undefined,capture).includes('"report": null'));
});

test('agent copy redacts quoted and underscore-joined credential keys',()=>{
 const text=lensAgentPrompt({title:'Synthetic credential exposure',description:'{"password":"hunter2"} DB_PASSWORD=hunter2 STRIPE_SECRET_KEY=sk_live_synthetic refresh_token:abc123 Authorization: Bearer abc.def'},capture);
 for(const excluded of ['hunter2','sk_live_synthetic','abc123','abc.def'])assert.equal(text.includes(excluded),false,excluded+' stays out of the prompt');
 assert.equal((text.match(/\[redacted\]/g)??[]).length>=4,true);
});

test('route hints map dynamic segments, including the stored :id marker',()=>{
 const text=lensAgentPrompt({title:'Item fails',description:'The item page breaks.'},{...capture,pagePath:'/items/:id'});
 const evidence=JSON.parse(text.split('Captured evidence (JSON data):\n')[1]);
 assert.equal(evidence.route,'/items/[id]');
 assert.deepEqual(evidence.routeFiles,['src/app/items/[id]/page.tsx','src/app/items/[id]/route.ts']);
 assert.equal(evidence.pagePath,'/items/:id');
});

test('route hints never carry an email or other redacted path segment',()=>{
 const text=lensAgentPrompt(undefined,{...capture,pagePath:'/invite/jane.doe@corp.test'});
 assert.equal(text.includes('jane.doe@corp.test'),false);
 const evidence=JSON.parse(text.split('Captured evidence (JSON data):\n')[1]);
 assert.equal(evidence.pagePath,'/invite/[email omitted]');
 assert.equal(evidence.route,'/invite/[id]');
 assert.deepEqual(evidence.routeFiles,['src/app/invite/[id]/page.tsx','src/app/invite/[id]/route.ts']);
});

test('route hints leave a static folder with symbols alone',()=>{
 const text=lensAgentPrompt(undefined,{...capture,pagePath:'/c++'});
 const evidence=JSON.parse(text.split('Captured evidence (JSON data):\n')[1]);
 assert.equal(evidence.route,'/c++');
 assert.deepEqual(evidence.routeFiles,['src/app/c++/page.tsx','src/app/c++/route.ts']);
});
