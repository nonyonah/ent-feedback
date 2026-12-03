import {maskingProfile,recorderVersion,replayCompressedLimit,replayRawLimit,scrubReplay} from './replay-privacy';

export async function compressReplay(events:unknown){
  if(typeof CompressionStream==='undefined')throw Error('Replay compression is unavailable in this browser. Submit without replay.');
  const text=JSON.stringify(scrubReplay(events));
  if(new TextEncoder().encode(text).length>replayRawLimit)throw Error('Replay is too large. Submit without replay.');
  const blob=await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
  if(blob.size>replayCompressedLimit)throw Error('Replay exceeds 2 MB. Submit without replay.');
  return new Blob([blob],{type:'application/gzip'});
}

export function requestHostReplay(origin:string,host:Window,timeout=8000):Promise<unknown>{
  const requestId=crypto.randomUUID();
  return new Promise((resolve,reject)=>{
    const finish=()=>{window.removeEventListener('message',message);clearTimeout(timer);};
    const message=(event:MessageEvent)=>{
      if(event.origin!==origin||event.source!==host||event.data?.type!=='ent:lens-replay-data'||event.data.requestId!==requestId)return;
      finish();
      if(event.data.recorderVersion!==recorderVersion||event.data.maskingProfile!==maskingProfile||!Array.isArray(event.data.events))return reject(Error('Replay is unavailable. Submit without replay.'));
      resolve(event.data.events);
    };
    const timer=setTimeout(()=>{finish();reject(Error('Replay is unavailable. Submit without replay.'));},timeout);
    window.addEventListener('message',message);
    try{host.postMessage({type:'ent:lens-replay-request',requestId},origin);}catch{finish();reject(Error('Replay host is unavailable.'));}
  });
}
