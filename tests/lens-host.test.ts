import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {lensHostOffer,lensHostVisibility} from '../src/lib/lens-host';

test('a host visibility message opts into Lens only when it says so explicitly',()=>{
 assert.deepEqual(lensHostVisibility({type:'ent:visibility',open:true,lens:true}),{open:true,lens:true});
 assert.deepEqual(lensHostVisibility({type:'ent:visibility',open:false}),{open:false,lens:false});
 assert.deepEqual(lensHostVisibility({type:'ent:visibility',open:true,lens:'on'}),{open:true,lens:false});
 assert.deepEqual(lensHostVisibility({type:'ent:visibility',open:1,lens:1}),{open:false,lens:false});
 assert.deepEqual(lensHostVisibility(null),{open:false,lens:false});
 assert.deepEqual(lensHostVisibility('ent:visibility'),{open:false,lens:false});
});

test('capture is offered only on an embedded surface whose host opted in and whose workspace enabled it',()=>{
 assert.equal(lensHostOffer(true,true,true),true);
 assert.equal(lensHostOffer(false,true,true),false,'standalone widgets cannot capture');
 assert.equal(lensHostOffer(true,false,true),false,'an embed without data-lens cannot capture');
 assert.equal(lensHostOffer(true,true,false),false,'a disabled workspace cannot capture');
});

test('the host loader carries its Lens capability in every visibility handshake',async()=>{
 const host=await readFile('public/widget.js','utf8');
 assert.equal((host.match(/type:"ent:visibility"/g)??[]).length,3);
 assert.equal((host.match(/type:"ent:visibility"[^}]*lens:lensEnabled/g)??[]).length,3);
 assert.ok(host.includes('const lensEnabled = script.dataset.lens === "on"'));
 assert.match(host,/if \(!lensEnabled \|\| !lensConfig\?\.lens\) return stopLens\("unavailable"\)/);
});
