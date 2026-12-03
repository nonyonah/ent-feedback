import 'server-only';
import {randomUUID} from 'node:crypto';
import {and, asc, eq, gte, isNull, lt, lte, sql, type SQL} from 'drizzle-orm';
import {z} from 'zod';
import {getDb,type Queryable} from '@/server/db/client';
import {feedback, jobs, pulseDigests, pulseLlmLogs, workspaceAiSettings} from '@/server/db/schema';
import {features} from '@/lib/features';
import {getServerEnv} from '@/server/env';
import {jsonCompletion} from '@/server/ai/json-completion';
import {refreshPulseClusters} from './data';
import {generatePulseClusterNarrative} from './narrative';
import {pulseBudgetAllows, pulseReservation} from './budget';
import {generateWeeklySummary, mondayUtc} from '@/server/ai/weekly-summary';
import {deliverPendingPulseDigests,deliverPulseDigest} from './deliver';
import {refreshPulseEmbeddings} from './embeddings';
import {pulseAllowed} from './access';

export {pulseAllowed};
const type='pulse_digest';
const jobPayload=z.object({workspaceId:z.uuid(),digestId:z.uuid(),periodEnd:z.iso.datetime().optional()}).strict();

export async function enqueuePulseDigest(workspaceId:string,now=new Date(),periodEnd=now){
  return getDb().transaction(async tx=>{
    await tx.select().from(workspaceAiSettings).where(eq(workspaceAiSettings.workspaceId,workspaceId)).for('update');
    if(!await pulseAllowed(workspaceId,tx))throw Error('Pulse is not enabled for this workspace.');
    const dedupeKey='pulse:'+workspaceId+':'+mondayUtc(now).toISOString();
    const [existing]=await tx.select().from(jobs).where(and(sql`${jobs.payload}->>'workspaceId' = ${workspaceId}`,eq(jobs.type,type),eq(jobs.dedupeKey,dedupeKey))).limit(1);
    if(existing)return jobPayload.parse(existing.payload).digestId;
    const id=randomUUID();
    await tx.insert(pulseDigests).values({id,workspaceId,payload:{},rendered:'',promptVersion:'pulse-v1',model:'template'});
    await tx.insert(jobs).values({type,dedupeKey,payload:{workspaceId,digestId:id,periodEnd:periodEnd.toISOString()},runAt:now});
    return id;
  });
}

/** An admin asking for a digest now regenerates this week's, even when one already completed. */
export async function regeneratePulseDigest(workspaceId:string,now=new Date()){
  return getDb().transaction(async tx=>{
    await tx.select().from(workspaceAiSettings).where(eq(workspaceAiSettings.workspaceId,workspaceId)).for('update');
    if(!await pulseAllowed(workspaceId,tx))throw Error('Pulse is not enabled for this workspace.');
    const dedupeKey='pulse:'+workspaceId+':'+mondayUtc(now).toISOString();
    const [existing]=await tx.select({id:jobs.id,payload:jobs.payload}).from(jobs).where(and(eq(jobs.type,type),eq(jobs.dedupeKey,dedupeKey))).limit(1);
    if(existing){
      await tx.update(jobs).set({status:'pending',attempts:0,lockedAt:null,lastError:null,runAt:now,updatedAt:now}).where(eq(jobs.id,existing.id));
      return jobPayload.parse(existing.payload).digestId;
    }
    const id=randomUUID();
    await tx.insert(pulseDigests).values({id,workspaceId,payload:{},rendered:'',promptVersion:'pulse-v1',model:'template'});
    await tx.insert(jobs).values({type,dedupeKey,payload:{workspaceId,digestId:id,periodEnd:now.toISOString()},runAt:now});
    return id;
  });
}

/** Drains due digest jobs, including retries the weekly stage left parked. */
/**
 * A worker that died leaves a running lease no digest recovers on its own.
 * Reclaim expired leases inside the caller's transaction, and when the job has
 * no attempts left, fail its digest too so the UI stops saying "Preparing".
 */
async function reclaimPulseLeases(tx:Queryable,scope:SQL|undefined,now:Date){
 const rows=await tx.select({id:jobs.id,payload:jobs.payload,attempts:jobs.attempts,maxAttempts:jobs.maxAttempts}).from(jobs)
  .where(and(scope,eq(jobs.status,'running'),lt(jobs.lockedAt,new Date(now.getTime()-10*60000)))!).for('update',{skipLocked:true});
 for(const row of rows){
  const exhausted=row.attempts>=row.maxAttempts;
  await tx.update(jobs).set({status:exhausted?'failed':'pending',lockedAt:null,...(exhausted?{lastError:'Pulse lease expired'}:{}),updatedAt:now}).where(and(scope,eq(jobs.id,row.id))!);
  if(!exhausted)continue;
  const {workspaceId,digestId}=jobPayload.parse(row.payload);
  await tx.update(pulseDigests).set({status:'failed',updatedAt:now}).where(and(eq(pulseDigests.workspaceId,workspaceId),eq(pulseDigests.id,digestId)));
 }
}

export async function processPendingPulseDigests(limit=1){
  if(!features.pulse)return {processed:0};
  const now=new Date(),db=getDb(),batch=Math.max(1,Math.min(5,limit));
  const due=await db.transaction(async tx=>{
    // A worker that timed out leaves a running lease the digest never recovers on its own.
    await reclaimPulseLeases(tx,and(eq(jobs.type,type)),now);
    return tx.select({id:jobs.id,payload:jobs.payload}).from(jobs)
      .where(and(eq(jobs.type,type),eq(jobs.status,'pending'),lte(jobs.runAt,now),sql`${jobs.attempts}<${jobs.maxAttempts}`))
      .orderBy(asc(jobs.runAt),asc(jobs.id)).limit(batch).for('update',{skipLocked:true});
  });
  let processed=0;
  for(const row of due){
    const {workspaceId,digestId,periodEnd}=jobPayload.parse(row.payload);
    if(!await pulseAllowed(workspaceId)){
      await db.update(jobs).set({status:'failed',lastError:'Pulse is not enabled for this workspace',updatedAt:now}).where(eq(jobs.id,row.id));
      continue;
    }
    await processPulseDigest(workspaceId,digestId,now,periodEnd?new Date(periodEnd):now);
    processed++;
  }
  await deliverPendingPulseDigests(2).catch(()=>0);
  return {processed};
}

async function pulseCompletion(workspaceId:string,digestId:string,system:string,payload:unknown){
  const env=getServerEnv();
  if(!env.AI_BASE_URL||!env.AI_API_KEY||!env.AI_MODEL)throw Error('AI provider unavailable');
  const model=env.AI_MODEL,month=new Date().toISOString().slice(0,7);
  const tokens=pulseReservation({system,payload});
  const reservation=await getDb().transaction(async tx=>{
    await tx.select().from(workspaceAiSettings).where(eq(workspaceAiSettings.workspaceId,workspaceId)).for('update');
    if(!await pulseAllowed(workspaceId,tx))throw Error('Pulse consent is disabled');
    const [used]=await tx.select({tokens:sql<number>`coalesce(sum(${pulseLlmLogs.tokens}),0)::int`}).from(pulseLlmLogs).where(and(eq(pulseLlmLogs.workspaceId,workspaceId),eq(pulseLlmLogs.month,month)));
    if(!pulseBudgetAllows(used?.tokens??0,tokens))throw Error('Pulse monthly token cap reached');
    const [row]=await tx.insert(pulseLlmLogs).values({workspaceId,digestId,month,tokens,model,status:'reserved'}).returning({id:pulseLlmLogs.id});
    return row.id;
  });
  try{
    const result=await jsonCompletion(system,payload);
    await getDb().update(pulseLlmLogs).set({status:'completed',updatedAt:new Date()}).where(and(eq(pulseLlmLogs.workspaceId,workspaceId),eq(pulseLlmLogs.id,reservation)));
    return JSON.stringify(result);
  }catch(error){
    await getDb().update(pulseLlmLogs).set({status:'failed',updatedAt:new Date()}).where(and(eq(pulseLlmLogs.workspaceId,workspaceId),eq(pulseLlmLogs.id,reservation)));
    throw error;
  }
}

export async function processPulseDigest(workspaceId:string,digestId:string,now=new Date(),periodEnd=now){
  if(!await pulseAllowed(workspaceId))return;
  const db=getDb();
  const scope=and(sql`${jobs.payload}->>'workspaceId' = ${workspaceId}`,sql`${jobs.payload}->>'digestId' = ${digestId}`,eq(jobs.type,type));
  const [job]=await db.transaction(async tx=>{
    await reclaimPulseLeases(tx,scope,now);
    const [next]=await tx.select().from(jobs).where(and(scope,eq(jobs.status,'pending'),lte(jobs.runAt,now),sql`${jobs.attempts}<${jobs.maxAttempts}`)).orderBy(asc(jobs.runAt)).limit(1).for('update',{skipLocked:true});
    if(!next)return [];
    return tx.update(jobs).set({status:'running',attempts:next.attempts+1,lockedAt:now,updatedAt:now}).where(and(scope,eq(jobs.id,next.id))).returning();
  });
  if(!job)return;
  const lease=and(scope,eq(jobs.id,job.id),eq(jobs.status,'running'),eq(jobs.attempts,job.attempts),eq(jobs.lockedAt,now));
  try{
    await refreshPulseEmbeddings(workspaceId).catch(()=>0);
    const clusters=await refreshPulseClusters(workspaceId,now);
    const since=new Date(periodEnd.getTime()-7*86400000);
    const metrics=await generateWeeklySummary(workspaceId,since,periodEnd);
    const shipped=await db.select({id:feedback.id,title:feedback.title}).from(feedback).where(and(eq(feedback.workspaceId,workspaceId),isNull(feedback.deletedAt),isNull(feedback.mergedIntoId),eq(feedback.status,'shipped'),gte(feedback.shippedAt,since))).limit(20);
    const base={period:{since:since.toISOString(),until:periodEnd.toISOString()},metrics,topClusters:clusters.slice(0,5),movers:[...clusters].sort((a,b)=>b.inputs.momentum-a.inputs.momentum).slice(0,3),newLensFingerprints:[...new Set(clusters.flatMap(cluster=>cluster.fingerprints))].slice(0,20),shipped};
    const narratives=await Promise.all(base.topClusters.map(async cluster=>{
      const narrative=await generatePulseClusterNarrative({evidence:[{id:cluster.id,text:JSON.stringify({title:cluster.label.slice(0,160),score:cluster.score,inputs:cluster.inputs,members:cluster.members.slice(0,20).map(member=>({id:member.id,title:member.title.slice(0,160)}))}),numbers:Object.values(cluster.inputs)}]},request=>pulseCompletion(workspaceId,digestId,request.system,{...request.payload,validationErrors:request.errors}));
      return narrative;
    }));
    const payload={...base,narratives:base.topClusters.map((cluster,index)=>({clusterId:cluster.id,label:narratives[index].narrative?.label??null,explanation:narratives[index].narrative?.explanation??[],source:narratives[index].source}))};
    const generated=narratives.some(narrative=>narrative.source==='completion');
    const sections=narratives.map(narrative=>[narrative.narrative?.label,...(narrative.narrative?.explanation??[])].filter(Boolean).join('\n'));
    const rendered=[...metrics.points,...sections,payload.shipped.length?'Shipped: '+payload.shipped.map(post=>post.title.slice(0,160)).join('; '):'No shipped items this week.'].join('\n\n');
    await db.transaction(async tx=>{
      const [active]=await tx.select({id:jobs.id}).from(jobs).where(lease).for('update');
      if(!active)return;
      if(!await pulseAllowed(workspaceId,tx))throw Error('Pulse consent disabled before completion');
      await tx.update(pulseDigests).set({payload,rendered,status:'completed',model:generated?getServerEnv().AI_MODEL??'template':'template',updatedAt:new Date()}).where(and(eq(pulseDigests.workspaceId,workspaceId),eq(pulseDigests.id,digestId)));
      await tx.update(jobs).set({status:'succeeded',lockedAt:null,lastError:null,updatedAt:new Date()}).where(lease);
    });
    await deliverPulseDigest(workspaceId,digestId,{now});
  }catch{
    const failed=job.attempts>=job.maxAttempts;
    await db.update(jobs).set({status:failed?'failed':'pending',lockedAt:null,lastError:'Pulse digest could not complete',runAt:new Date(Date.now()+Math.min(3600,30*2**(job.attempts-1))*1000),updatedAt:new Date()}).where(lease);
    if(failed)await db.update(pulseDigests).set({status:'failed',updatedAt:new Date()}).where(and(eq(pulseDigests.workspaceId,workspaceId),eq(pulseDigests.id,digestId)));
  }
}
