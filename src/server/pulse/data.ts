import 'server-only';
import {createHash, randomUUID} from 'node:crypto';
import {and, asc, desc, eq, inArray, isNull, lt, sql} from 'drizzle-orm';
import {getDb} from '@/server/db/client';
import {comments, feedback, feedbackTags, lensReports, pulseClusters, pulseClusterMembers, pulseOverrides, pulseScoreSnapshots, votes, workspaceAiSettings} from '@/server/db/schema';
import {clusterPulse} from './clusters';
import {scorePulse} from './score';
import {readValidPulseDuplicateHints} from './duplicate-hints';
import {readPulseSemanticPairs} from './semantic';
import {getServerEnv} from '@/server/env';

export async function refreshPulseClusters(workspaceId:string, now=new Date()) {
  return getDb().transaction(async tx => {
    const [setting]=await tx.select().from(workspaceAiSettings).where(eq(workspaceAiSettings.workspaceId,workspaceId)).for('update');
    if(!setting?.pulseEnabled)return [];
    const posts=await tx.select({id:feedback.id,title:feedback.title,category:feedback.category}).from(feedback)
      .where(and(eq(feedback.workspaceId,workspaceId),isNull(feedback.deletedAt),isNull(feedback.mergedIntoId))).orderBy(asc(feedback.id)).limit(2001);
    if(posts.length>2000)throw Error('Pulse currently supports up to 2000 active requests per workspace.');
    const ids=posts.map(post=>post.id);
    if(!ids.length)return [];
    const labels=await tx.select().from(feedbackTags).where(and(eq(feedbackTags.workspaceId,workspaceId),inArray(feedbackTags.feedbackId,ids)));
    const reports=await tx.select().from(lensReports).where(and(eq(lensReports.workspaceId,workspaceId),inArray(lensReports.feedbackId,ids),sql`${lensReports.expiresAt} > ${now}`));
    const ballots=await tx.select({feedbackId:votes.feedbackId,userId:votes.userId,guestId:votes.guestActorId,createdAt:votes.createdAt}).from(votes).where(and(eq(votes.workspaceId,workspaceId),inArray(votes.feedbackId,ids)));
    const replies=await tx.select({feedbackId:comments.feedbackId,userId:comments.authorUserId,guestId:comments.guestActorId,email:comments.guestEmail}).from(comments).where(and(eq(comments.workspaceId,workspaceId),inArray(comments.feedbackId,ids),isNull(comments.deletedAt)));
    const previous=await tx.select().from(pulseClusters).where(eq(pulseClusters.workspaceId,workspaceId));
    const members=await tx.select().from(pulseClusterMembers).where(eq(pulseClusterMembers.workspaceId,workspaceId));
    const overrides=await tx.select().from(pulseOverrides).where(eq(pulseOverrides.workspaceId,workspaceId));
    const hints=await readValidPulseDuplicateHints(tx,workspaceId);
    const embeddingModel=getServerEnv().AI_EMBEDDING_MODEL;
    const semantic=embeddingModel?await readPulseSemanticPairs(tx,workspaceId,embeddingModel).catch(()=>[]):[];
    const groups=clusterPulse(posts.map(post=>({...post,tags:labels.filter(row=>row.feedbackId===post.id).map(row=>row.tagId),lensFingerprints:reports.filter(row=>row.feedbackId===post.id).map(row=>row.fingerprint),duplicateIds:[...hints.filter(hint=>hint.sourceFeedbackId===post.id).map(hint=>hint.targetFeedbackId),...semantic.filter(pair=>pair.source===post.id).map(pair=>pair.target),...semantic.filter(pair=>pair.target===post.id).map(pair=>pair.source)]})),previous.map(row=>({id:row.id,memberIds:members.filter(member=>member.clusterId===row.id&&member.feedbackId).map(member=>member.feedbackId!)})));
    const results=[];
    for(const group of groups){
      const id=previous.some(row=>row.id===group.id)?group.id:randomUUID();
      const selected=posts.filter(post=>group.memberIds.includes(post.id));
      const selectedReports=reports.filter(row=>group.memberIds.includes(row.feedbackId));
      const selectedVotes=ballots.filter(row=>group.memberIds.includes(row.feedbackId));
      const selectedComments=replies.filter(row=>group.memberIds.includes(row.feedbackId));
      const override=overrides.find(row=>row.clusterId===id);
      const voter=(row:typeof ballots[number])=>row.userId?'u:'+row.userId:row.guestId?'g:'+row.guestId:null;
      const distinct=(values:(string|null)[])=>new Set(values.filter((value):value is string=>Boolean(value))).size;
      const last14=selectedVotes.filter(row=>row.createdAt>=new Date(now.getTime()-14*86400000)&&row.createdAt<now);
      const prev14=selectedVotes.filter(row=>row.createdAt>=new Date(now.getTime()-28*86400000)&&row.createdAt<new Date(now.getTime()-14*86400000));
      const scored=scorePulse({uniqueVoters:distinct(selectedVotes.map(voter)),uniqueCommenters:distinct(selectedComments.map(row=>row.userId?'u:'+row.userId:row.guestId?'g:'+row.guestId:row.email?'e:'+row.email.toLowerCase():null)),uniqueLensReporters:distinct(selectedReports.map(row=>row.reporterKey)),last14:last14.length,prev14:prev14.length,effort:override?.effort??2,severity:override?.blocking?'blocking':selectedReports.some(row=>row.consoleErrors.length||row.networkFailures.length)?'lens-evidence':'default'});
      const inputs={uniqueVoters:scored.inputs.uniqueVoters,uniqueCommenters:scored.inputs.uniqueCommenters,uniqueLensReporters:scored.inputs.uniqueLensReporters,last14:scored.inputs.last14,prev14:scored.inputs.prev14,demand:scored.demand,momentum:scored.momentum,severity:scored.severity,segment:scored.segment,effort:scored.effort,blocking:override?.blocking?1:0,priority:scored.priority};
      const title=selected[0].title.slice(0,160);
      const fingerprint=createHash('sha256').update(group.memberIds.join(':')).digest('hex');
      await tx.insert(pulseClusters).values({id,workspaceId,fingerprint,title}).onConflictDoUpdate({target:pulseClusters.id,set:{title,fingerprint,updatedAt:now}});
      await tx.delete(pulseClusterMembers).where(and(eq(pulseClusterMembers.workspaceId,workspaceId),eq(pulseClusterMembers.clusterId,id)));
      await tx.insert(pulseClusterMembers).values(group.memberIds.map(feedbackId=>({workspaceId,clusterId:id,feedbackId})));
      await tx.insert(pulseScoreSnapshots).values({workspaceId,clusterId:id,score:scored.priority,inputs});
      results.push({id,label:title,score:scored.priority,inputs,members:selected.map(post=>({id:post.id,title:post.title})),fingerprints:selectedReports.filter(row=>row.createdAt>=new Date(now.getTime()-7*86400000)).map(row=>row.fingerprint)});
    }
    const activeIds=results.map(row=>row.id);
    for(const old of previous.filter(row=>!activeIds.includes(row.id)))await tx.delete(pulseClusters).where(and(eq(pulseClusters.workspaceId,workspaceId),eq(pulseClusters.id,old.id)));
    await tx.delete(pulseScoreSnapshots).where(and(eq(pulseScoreSnapshots.workspaceId,workspaceId),lt(pulseScoreSnapshots.createdAt,new Date(now.getTime()-90*86400000))));
    return results.sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
  });
}

export async function readPulseClusters(workspaceId:string){
  const db=getDb();
  const [clusters,snapshots,members]=await Promise.all([
    db.select().from(pulseClusters).where(eq(pulseClusters.workspaceId,workspaceId)),
    db.select().from(pulseScoreSnapshots).where(eq(pulseScoreSnapshots.workspaceId,workspaceId)).orderBy(desc(pulseScoreSnapshots.createdAt)),
    db.select({clusterId:pulseClusterMembers.clusterId,id:feedback.id,title:feedback.title,status:feedback.status}).from(pulseClusterMembers).innerJoin(feedback,and(eq(feedback.workspaceId,pulseClusterMembers.workspaceId),eq(feedback.id,pulseClusterMembers.feedbackId))).where(and(eq(pulseClusterMembers.workspaceId,workspaceId),isNull(feedback.deletedAt),isNull(feedback.mergedIntoId))),
  ]);
  const feedbackIds=members.map(member=>member.id);
  const voices=feedbackIds.length?await db.select({feedbackId:comments.feedbackId,body:comments.body,createdAt:comments.createdAt}).from(comments)
    .where(and(eq(comments.workspaceId,workspaceId),inArray(comments.feedbackId,feedbackIds),isNull(comments.deletedAt)))
    .orderBy(desc(comments.createdAt)).limit(400):[];
  return clusters.map(row=>{
    const snapshot=snapshots.find(item=>item.clusterId===row.id);
    const clusterMembers=members.filter(member=>member.clusterId===row.id);
    const ids=new Set(clusterMembers.map(member=>member.id));
    return {id:row.id,label:row.title,score:snapshot?.score??0,inputs:(snapshot?.inputs??{}) as Record<string,number>,
      members:clusterMembers.map(member=>({id:member.id,title:member.title,status:member.status})),
      evidence:voices.filter(voice=>ids.has(voice.feedbackId)).slice(0,2).map(voice=>({body:voice.body.replace(/\s+/g,' ').trim().slice(0,280),createdAt:voice.createdAt.toISOString()}))};
  }).filter(row=>row.members.length).sort((a,b)=>b.score-a.score);
}
