import {randomUUID} from 'node:crypto';
import {and,eq} from 'drizzle-orm';
import {z} from 'zod';
import {requireFeature} from '@/server/features';
import {getDb} from '@/server/db/client';
import {lensReplays,lensSettings} from '@/server/db/schema';
import {feedbackActor,requireBoard} from '@/server/feedback-access';
import {consumeRateLimit} from '@/server/rate-limit';
import {limitFeedbackReadRequest} from '@/server/read-budget';
import {putReplay,deleteImage} from '@/server/storage';
import {runService,ServiceError,toResponse} from '@/server/result';
import {sanitizeReplayUpload} from '@/server/lens/replay-upload';
import {replayCompressedLimit} from '@/lens/replay-privacy';

export async function POST(request:Request){
  return toResponse(await runService(async()=>{
    requireFeature('lens');
    const origin=request.headers.get('origin');
    let sameOrigin=false;try{sameOrigin=Boolean(origin&&new URL(origin).origin===new URL(request.url).origin);}catch{}
    if(!sameOrigin)throw new ServiceError('forbidden','Upload a replay from the report form.');
    if(!/^multipart\/form-data;\s*boundary=/i.test(request.headers.get('content-type')??''))throw new ServiceError('validation','Use a multipart replay upload.');
    await limitFeedbackReadRequest();
    const reader=request.body?.getReader();if(!reader)throw new ServiceError('validation','Choose a replay.');
    const chunks:Uint8Array[]=[];let length=0;
    while(true){const part=await reader.read();if(part.done)break;length+=part.value.length;if(length>replayCompressedLimit+65536){await reader.cancel();throw new ServiceError('validation','Replay exceeds 2 MB.');}chunks.push(part.value);}
    const form=await new Response(Buffer.concat(chunks),{headers:{'content-type':request.headers.get('content-type')!}}).formData();
    const workspaceId=z.uuid().parse(form.get('workspaceId')),boardId=z.uuid().parse(form.get('boardId'));
    await requireBoard(workspaceId,boardId);
    const actor=await feedbackActor(workspaceId,typeof form.get('guestToken')==='string'?String(form.get('guestToken')):undefined);
    await consumeRateLimit('lens-replay:'+workspaceId+':'+(actor.user?.id??actor.guestId),6,60);
    const db=getDb();
    const [settings]=await db.select({enabled:lensSettings.enabled,replay:lensSettings.replayEnabled}).from(lensSettings).where(eq(lensSettings.workspaceId,workspaceId)).limit(1);
    if(!settings?.enabled||!settings.replay)throw new ServiceError('forbidden','Replays are not enabled for this workspace.');
    const file=form.get('file');if(!(file instanceof File)||file.type!=='application/gzip'||file.size>replayCompressedLimit)throw new ServiceError('validation','Choose a gzip replay under 2 MB.');
    let replay:ReturnType<typeof sanitizeReplayUpload>;
    try{replay=sanitizeReplayUpload(Buffer.from(await file.arrayBuffer()),String(form.get('recorderVersion')),String(form.get('maskingProfile')));}catch{throw new ServiceError('validation','This replay is invalid or exceeds the replay limits.');}
    const id=randomUUID(),key=`lens/${workspaceId}/${id}.json.gz`;
    await db.transaction(async tx=>{
        const [current]=await tx.select({enabled:lensSettings.enabled,replay:lensSettings.replayEnabled}).from(lensSettings).where(eq(lensSettings.workspaceId,workspaceId)).for('update');
        if(!current?.enabled||!current.replay)throw new ServiceError('forbidden','Replays are no longer enabled.');
        await tx.insert(lensReplays).values({id,workspaceId,uploadedByUserId:actor.user?.id??null,guestActorId:actor.guestId,objectKey:key,bytesCompressed:replay.bytes.length,durationMs:replay.durationMs,eventCount:replay.eventCount,recorderVersion:replay.recorderVersion,maskingProfile:replay.maskingProfile,status:'pending',expiresAt:new Date(Date.now()+86400000)});
    });
    try{await putReplay(key,replay.bytes);}
    catch(error){
      await deleteImage(key).catch(()=>{});
      await db.update(lensReplays).set({expiresAt:new Date()}).where(and(eq(lensReplays.workspaceId,workspaceId),eq(lensReplays.id,id))).catch(()=>{});
      throw error;
    }
    return {id};
  }));
}
