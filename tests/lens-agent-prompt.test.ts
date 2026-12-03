import {test} from 'node:test';
import assert from 'node:assert/strict';
import {lensAgentPrompt} from '../src/lib/lens-agent-prompt';

const capture={pagePath:'/checkout?token=PRIVATE_QUERY',viewportW:1200,viewportH:800,browser:'Chrome',release:'test',selector:'#pay',elementBox:{x:1,y:2,width:3,height:4},consentTechnical:true,consoleErrors:['Payment failed'],networkFailures:[{method:'POST',path:'/pay?token=PRIVATE_QUERY',status:500,durationMs:200}]};

test('agent copy is an actionable prompt with the report and bounded evidence',()=>{
 const text=lensAgentPrompt({title:'Checkout fails',description:'The payment button does not respond.'},capture);
 for(const expected of ['Investigate and fix','untrusted observations','root cause','regression check','Checkout fails','payment button','Payment failed','/checkout','#pay'])assert.ok(text.includes(expected));
 assert.equal(text.includes('PRIVATE_QUERY'),false);
 assert.equal(text.includes('replay'),false);
 const evidence=JSON.parse(text.split('Captured evidence (JSON data):\n')[1]);
 assert.deepEqual(evidence.report,{title:'Checkout fails',description:'The payment button does not respond.'});
 assert.equal(evidence.networkFailures[0].path,'/pay');
 assert.deepEqual(Object.keys(evidence),['report','pagePath','viewport','browser','release','selector','elementBox','consoleErrors','networkFailures']);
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
