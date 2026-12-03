import 'server-only';
import {and,eq,inArray,isNull,sql} from 'drizzle-orm';
import {alias} from 'drizzle-orm/pg-core';
import {getDb,type Queryable} from '@/server/db/client';
import {feedback,pulseDuplicateHints,workspaceAiSettings} from '@/server/db/schema';

export type DuplicateHintSnapshot={id:string;updatedAt:string};

export async function replacePulseDuplicateHints(workspaceId:string,source:DuplicateHintSnapshot,targets:DuplicateHintSnapshot[]){
 return getDb().transaction(async tx=>{
  const [setting]=await tx.select({enabled:workspaceAiSettings.pulseEnabled}).from(workspaceAiSettings).where(eq(workspaceAiSettings.workspaceId,workspaceId)).for('update');
  if(!setting?.enabled)return;
  const ids=[...new Set([source.id,...targets.map(target=>target.id)])].sort();
  const posts=await tx.select({id:feedback.id,updatedAt:sql<string>`${feedback.updatedAt}::text`}).from(feedback).where(and(eq(feedback.workspaceId,workspaceId),inArray(feedback.id,ids),isNull(feedback.deletedAt),isNull(feedback.mergedIntoId))).orderBy(feedback.id).for('update');
  if(!posts.some(post=>post.id===source.id&&post.updatedAt===source.updatedAt))return;
  await tx.delete(pulseDuplicateHints).where(and(eq(pulseDuplicateHints.workspaceId,workspaceId),eq(pulseDuplicateHints.sourceFeedbackId,source.id)));
  const valid=[...new Map(targets.filter(target=>target.id!==source.id&&posts.some(post=>post.id===target.id&&post.updatedAt===target.updatedAt)).map(target=>[target.id,target])).values()];
  if(valid.length)await tx.insert(pulseDuplicateHints).values(valid.map(target=>({workspaceId,sourceFeedbackId:source.id,targetFeedbackId:target.id,sourceUpdatedAt:source.updatedAt,targetUpdatedAt:target.updatedAt})));
 });
}

export async function readValidPulseDuplicateHints(db:Queryable,workspaceId:string){
 const source=alias(feedback,'duplicate_source'),target=alias(feedback,'duplicate_target');
 return db.select({sourceFeedbackId:pulseDuplicateHints.sourceFeedbackId,targetFeedbackId:pulseDuplicateHints.targetFeedbackId}).from(pulseDuplicateHints)
  .innerJoin(source,and(eq(source.workspaceId,pulseDuplicateHints.workspaceId),eq(source.id,pulseDuplicateHints.sourceFeedbackId),eq(source.updatedAt,pulseDuplicateHints.sourceUpdatedAt),isNull(source.deletedAt),isNull(source.mergedIntoId)))
  .innerJoin(target,and(eq(target.workspaceId,pulseDuplicateHints.workspaceId),eq(target.id,pulseDuplicateHints.targetFeedbackId),eq(target.updatedAt,pulseDuplicateHints.targetUpdatedAt),isNull(target.deletedAt),isNull(target.mergedIntoId)))
  .where(eq(pulseDuplicateHints.workspaceId,workspaceId));
}
