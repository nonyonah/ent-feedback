import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync,gunzipSync} from 'node:zlib';
import {scrubReplay,safeReplayStyle,recorderVersion,maskingProfile,replayCompressedLimit,replayRawLimit} from '../src/lens/replay-privacy';
import {ReplayBuffer} from '../src/lens/replay-buffer';
import {compressReplay,requestHostReplay} from '../src/lens/replay-client';
import {sanitizeReplayUpload} from '../src/server/lens/replay-upload';

const secret='PRIVATE_CANARY_email@example.test',words='Checkout fails on the pay button';
function recording(){return [
  {type:4,timestamp:1000,data:{href:'https://example.test/path?token='+secret+'#'+secret,width:800,height:600,title:secret}},
  {type:2,timestamp:1001,data:{initialOffset:{top:0,left:0},node:{type:0,id:1,childNodes:[{type:2,id:2,tagName:'html',attributes:{'data-secret':secret},childNodes:[{type:2,id:3,tagName:'body',attributes:{style:'background-image:url('+secret+');width:800px'},childNodes:[{type:2,id:4,tagName:'input',attributes:{value:secret,placeholder:secret,title:secret,id:secret,class:secret},childNodes:[]},{type:3,id:5,textContent:words},{type:2,id:6,tagName:'a',attributes:{href:'/?token='+secret,'data-token':secret,onclick:secret},childNodes:[{type:3,id:7,textContent:words}]},{type:2,id:8,tagName:'style',attributes:{},childNodes:[{type:3,id:9,textContent:secret}]}]}]}]}}},
  {type:3,timestamp:1002,data:{source:0,texts:[{id:5,value:words}],attributes:[{id:4,attributes:{value:secret,'data-secret':secret,style:'color:red;background-image:url('+secret+')'}}],removes:[],adds:[{parentId:3,nextId:null,node:{type:2,id:10,tagName:'div',attributes:{'data-new':secret},childNodes:[{type:3,id:11,textContent:words}]}}]}},
  {type:3,timestamp:1003,data:{source:5,id:4,text:'password='+secret,isChecked:false}},
  {type:3,timestamp:1004,data:{source:8,rules:[secret]}},
  {type:5,timestamp:1005,data:{tag:secret,payload:secret}},
  {type:5,timestamp:1006,data:{tag:'ent:report',payload:{secret}}},
];}

test('snapshot metadata, URLs, inputs, scripts, data attributes and mutations are scrubbed while page text stays readable',()=>{
  const safe=scrubReplay(recording()),text=JSON.stringify(safe);
  assert.equal(text.includes(secret),false);
  assert.equal(text.includes(words),true,'page text stays readable');
  assert.equal(text.includes('password=********'),true,'a credential value becomes asterisks');
  assert.equal(text.includes('url('),false);
  assert.equal(text.includes('onclick'),false);
  assert.equal(text.includes('data-secret'),false);
  assert.equal(text.includes('about:blank'),true);
  assert.equal(safe.at(-1)?.data?.tag,'ent:report');
  assert.deepEqual(scrubReplay(safe),safe,'scrubbing is idempotent');
});

test('the stored gzip bytes never contain the privacy canaries after decompression',()=>{
  const result=sanitizeReplayUpload(gzipSync(JSON.stringify(recording())),recorderVersion,maskingProfile);
  const stored=gunzipSync(result.bytes).toString();assert.equal(stored.includes(secret),false);
  assert.equal(result.recorderVersion,'2.2.2');assert.equal(result.maskingProfile,'lens-redacted-v2');assert.equal(result.durationMs,5);
});

test('style allowlist keeps oklch theme colours but nothing that reaches the network',()=>{
  assert.equal(safeReplayStyle('color:oklch(0.21 0.01 250);background-color:oklab(0.62 0.1 260 / 40%);border-color:color-mix(in oklab, oklch(0.62 0.19 259.8) 40%, white)'),'color:oklch(0.21 0.01 250);background-color:oklab(0.62 0.1 260 / 40%);border-color:color-mix(in oklab, oklch(0.62 0.19 259.8) 40%, white)');
  assert.equal(safeReplayStyle('color:color(srgb 0.1 0.2 0.3);border-color:lab(52% 40 59)'),'color:color(srgb 0.1 0.2 0.3);border-color:lab(52% 40 59)');
  assert.equal(safeReplayStyle('background-image:url(https://example.test/x.png)'),'');
  assert.equal(safeReplayStyle('background-color:oklch(0.5 0.1 20);background-image:url(secret)'),'background-color:oklch(0.5 0.1 20)');
  assert.equal(safeReplayStyle('font-family:url(secret)'),'');
});

test('style allowlist keeps geometry but rejects URL, custom property and declaration breaks',()=>{
  assert.equal(safeReplayStyle('width:120px;display:flex;gap:4px;background-image:url(secret);--token:secret;content:"secret"'),'width:120px;display:flex;gap:4px');
  assert.equal(safeReplayStyle('transform:matrix(1,0,0,1,12,0)'), 'transform:matrix(1,0,0,1,12,0)');
  assert.equal(safeReplayStyle('background-image:linear-gradient(in oklab, #fff 0%, rgba(0,0,0,0) 100%)'),'background-image:linear-gradient(in oklab, #fff 0%, rgba(0,0,0,0) 100%)');
  assert.equal(safeReplayStyle('box-shadow:rgba(0, 0, 0, 0.1) 0px 1px 2px 0px'),'box-shadow:rgba(0, 0, 0, 0.1) 0px 1px 2px 0px');
  // Values are normalised to lower case on the way in; font names are case-insensitive.
  assert.equal(safeReplayStyle("font-family:Inter, 'Helvetica Neue', system-ui, sans-serif"),"font-family:inter, 'helvetica neue', system-ui, sans-serif");
  assert.equal(safeReplayStyle('background-image:url(https://example.test/a.png);color:oklch(0.5 0.1 20)'),'color:oklch(0.5 0.1 20)');
  // A fragment that tries to close the declaration and open a rule is dropped whole.
  assert.equal(safeReplayStyle('color:red;}body{background:url(secret)'),'color:red');
  assert.equal(safeReplayStyle('color:red}'),'');
});

test('invalid gzip, oversized compressed input, decompression bombs and wrong profiles are rejected',()=>{
  assert.throws(()=>sanitizeReplayUpload(Buffer.from('plain JSON'),recorderVersion,maskingProfile));
  assert.throws(()=>sanitizeReplayUpload(Buffer.alloc(replayCompressedLimit+1),recorderVersion,maskingProfile));
  assert.throws(()=>sanitizeReplayUpload(gzipSync('x'.repeat(replayRawLimit+1)),recorderVersion,maskingProfile));
  assert.throws(()=>sanitizeReplayUpload(gzipSync(JSON.stringify(recording())),'different',maskingProfile));
  assert.throws(()=>sanitizeReplayUpload(gzipSync(JSON.stringify(recording())),recorderVersion,'different'));
});

test('replays require a full snapshot, ordered timestamps and a bounded duration',()=>{
  assert.throws(()=>scrubReplay([{type:4,timestamp:1,data:{href:'',width:800,height:600}}]));
  const events=recording();events[events.length-1].timestamp=50000;assert.throws(()=>scrubReplay(events),/duration/);
  const reversed=recording();reversed[1].timestamp=0;assert.throws(()=>scrubReplay(reversed),/Unordered/);
});

test('canonical metadata anchors at the first snapshot and pointer offsets cannot extend the window',()=>{
  const events=recording();events[0].timestamp=0;
  const safe=scrubReplay(events);assert.equal(safe[0].timestamp,safe[1].timestamp);
  const extended=[...recording(),{type:3,timestamp:1007,data:{source:1,positions:[{id:4,x:1,y:1,timeOffset:999999999}]}}];
  assert.throws(()=>scrubReplay(extended));
});

test('ring keeps the full snapshot preceding the 30-second cutoff and stops mutation storms',()=>{
  const buffer=new ReplayBuffer();for(let i=0;i<=65000;i+=5000){buffer.add({type:4,timestamp:i,data:{href:'about:blank',width:800,height:600}});buffer.add({type:2,timestamp:i,data:{}});buffer.add({type:3,timestamp:i+1,data:{source:3,id:1,x:0,y:0}});}
  assert.equal(buffer.snapshot()?.find(event=>event.type===2)?.timestamp,35000);
  const storm=new ReplayBuffer();assert.equal(storm.add({type:3,timestamp:1000,data:{source:0,adds:Array.from({length:501},()=>({})),removes:[],texts:[],attributes:[]}}),false);assert.equal(storm.unavailable,true);assert.equal(storm.snapshot(),null);
  const large=new ReplayBuffer();assert.equal(large.add({type:2,timestamp:1,data:{padding:'x'.repeat(replayRawLimit)}}),false);
});

test('iframe gzip compression roundtrips and fails closed without CompressionStream',async()=>{
  const blob=await compressReplay(recording());assert.equal(blob.type,'application/gzip');
  const decoded=gunzipSync(Buffer.from(await blob.arrayBuffer())).toString();assert.equal(decoded.includes(secret),false);
  const original=globalThis.CompressionStream;
  try{Object.defineProperty(globalThis,'CompressionStream',{value:undefined,configurable:true});await assert.rejects(()=>compressReplay(recording()),/unavailable/);}
  finally{Object.defineProperty(globalThis,'CompressionStream',{value:original,configurable:true});}
});

test('iframe replay handoff accepts only the expected origin, source and request ID',async()=>{
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'window');
  const listeners=new Set<(event:MessageEvent)=>void>();
  const fakeWindow={addEventListener:(_type:string,handler:(event:MessageEvent)=>void)=>listeners.add(handler),removeEventListener:(_type:string,handler:(event:MessageEvent)=>void)=>listeners.delete(handler)};
  const events=scrubReplay(recording());
  const host={postMessage:(request:{requestId:string},origin:string)=>{
    assert.equal(origin,'https://host.test');
    queueMicrotask(()=>{
      const data={type:'ent:lens-replay-data',requestId:request.requestId,events,recorderVersion,maskingProfile};
      for(const event of [{origin:'https://evil.test',source:host,data},{origin,source:{},data},{origin,source:host,data:{...data,requestId:'wrong'}},{origin,source:host,data}])for(const listener of [...listeners])listener(event as unknown as MessageEvent);
    });
  }};
  try{Object.defineProperty(globalThis,'window',{value:fakeWindow,configurable:true});assert.deepEqual(await requestHostReplay('https://host.test',host as unknown as Window,100),events);assert.equal(listeners.size,0);}
  finally{if(descriptor)Object.defineProperty(globalThis,'window',descriptor);else Reflect.deleteProperty(globalThis,'window');}
});
