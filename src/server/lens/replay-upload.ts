import {gunzipSync,gzipSync} from 'node:zlib';
import {maskingProfile,recorderVersion,replayCompressedLimit,replayRawLimit,scrubReplay} from '@/lens/replay-privacy';

export function sanitizeReplayUpload(bytes:Buffer,version:string,profile:string){
  if(!bytes.length||bytes.length>replayCompressedLimit||bytes[0]!==31||bytes[1]!==139||version!==recorderVersion||profile!==maskingProfile)throw Error('Invalid replay upload');
  const raw=gunzipSync(bytes,{maxOutputLength:replayRawLimit});
  const events=scrubReplay(JSON.parse(raw.toString('utf8')));
  const safe=Buffer.from(JSON.stringify(events));if(safe.length>replayRawLimit)throw Error('Replay too large');
  const compressed=gzipSync(safe);if(compressed.length>replayCompressedLimit)throw Error('Replay too large');
  const first=events.find(event=>event.type===2)!;
  return {bytes:compressed,eventCount:events.length,durationMs:Math.round(events.at(-1)!.timestamp-first.timestamp),recorderVersion,maskingProfile};
}
