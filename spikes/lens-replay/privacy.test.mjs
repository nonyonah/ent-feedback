import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync,gunzipSync} from 'node:zlib';
import {existsSync,readFileSync} from 'node:fs';
export function snapshotWindow(events,cutoff){
  let start=-1;
  events.forEach((event,index)=>{if(event.type===2&&event.timestamp<=cutoff)start=index;});
  if(start<0)start=events.findIndex(event=>event.type===2);
  if(start<0)return [];
  const meta=events.slice(0,start).findLast(event=>event.type===4);
  return [...(meta?[meta]:[]),...events.slice(start)];
}
test('window retains a full snapshot preceding the cutoff and its metadata',()=>{
  const events=[{type:4,timestamp:0},{type:2,timestamp:1},{type:3,timestamp:10},{type:2,timestamp:20},{type:3,timestamp:35}];
  assert.deepEqual(snapshotWindow(events,30),[events[0],events[3],events[4]]);
});
test('a window without a full snapshot cannot replay',()=>assert.deepEqual(snapshotWindow([{type:3,timestamp:1}],0),[]));
test('gzip roundtrip preserves events',()=>{const data=JSON.stringify([{type:2,timestamp:1}]);assert.equal(gunzipSync(gzipSync(data)).toString(),data);});
const fixture=new URL('./events-form.json',import.meta.url);
test('browser recording hides passwords and email inputs/text',{skip:!existsSync(fixture)},()=>{
  const data=readFileSync(fixture,'utf8');
  for(const secret of ['PASSWORD_CANARY_987','email-input-canary@example.test','email-text-canary@example.test','typed-29@example.test'])assert.equal(data.includes(secret),false,secret);
});
test('baseline exposes tokens in URLs and data attributes: privacy release blocker',{skip:!existsSync(fixture)},()=>{
  const data=readFileSync(fixture,'utf8');
  for(const secret of ['URL_CANARY_987','FRAGMENT_CANARY_987','DATA_CANARY_987','PAGE_URL_CANARY_987','HASH_CANARY_987'])assert.equal(data.includes(secret),true,secret);
  const compressed=gunzipSync(gzipSync(data)).toString();
  assert.equal(compressed.includes('DATA_CANARY_987'),true);
});
const sizes=new URL('./bundle-sizes.json',import.meta.url);
test('built recorder stays below the 40 KB gzip limit',{skip:!existsSync(sizes)},()=>{
  assert.ok(JSON.parse(readFileSync(sizes,'utf8')).record.gzip<40000);
});
const resultsFile=new URL('./results.json',import.meta.url);
test('measured fixtures remain under the typical and hard compressed caps',{skip:!existsSync(resultsFile)},()=>{
  const results=JSON.parse(readFileSync(resultsFile,'utf8'));
  assert.equal(results.pages.length,5);
  for(const page of results.pages){assert.ok(page.gzipBytes<500000);assert.ok(page.gzipBytes<2000000);assert.ok(page.elapsedMs>=30000);}
});
test('measured player is sandboxed and cursor survives playback changes',{skip:!existsSync(resultsFile)},()=>{
  const {player}=JSON.parse(readFileSync(resultsFile,'utf8'));
  assert.equal(player.sandbox,'allow-same-origin');
  for(const name of ['hostScript','hostInline','replayScript','replayInline'])assert.equal(player[name],false);
  assert.equal(player.attached,true);assert.equal(player.survives,true);
});
