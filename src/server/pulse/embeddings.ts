import 'server-only';
import {createHash} from 'node:crypto';
import {and,eq,isNull,notInArray,sql} from 'drizzle-orm';
import {getDb} from '@/server/db/client';
import {feedback,pulseEmbeddings} from '@/server/db/schema';
import {getServerEnv} from '@/server/env';
import {embedTexts} from '@/server/ai/embeddings';
import {pulseAllowed} from './access';

const batchSize=32;
const maxPerRun=192;

export function pulseEmbeddingHash(title:string,body:string){
  return createHash('sha256').update(title+'\n'+body.slice(0,2000)).digest('hex');
}

/** Embeds the active requests whose text changed since the last run. Best-effort: the caller keeps clusters working without it. */
export async function refreshPulseEmbeddings(workspaceId:string){
  const env=getServerEnv();
  const model=env.AI_EMBEDDING_MODEL;
  if(!model)return 0;
  const db=getDb();
  const posts=await db.select({id:feedback.id,title:feedback.title,body:feedback.body}).from(feedback)
    .where(and(eq(feedback.workspaceId,workspaceId),isNull(feedback.deletedAt),isNull(feedback.mergedIntoId))).orderBy(feedback.id).limit(2001);
  if(!posts.length){
    await db.delete(pulseEmbeddings).where(eq(pulseEmbeddings.workspaceId,workspaceId));
    return 0;
  }
  const stored=new Map((await db.select({feedbackId:pulseEmbeddings.feedbackId,contentHash:pulseEmbeddings.contentHash,model:pulseEmbeddings.model}).from(pulseEmbeddings).where(eq(pulseEmbeddings.workspaceId,workspaceId))).map(row=>[row.feedbackId,row.contentHash+'|'+row.model]));
  const stale=posts.filter(post=>stored.get(post.id)!==pulseEmbeddingHash(post.title,post.body)+'|'+model).slice(0,maxPerRun);
  let embedded=0,allowed=true;
  for(let index=0;index<stale.length;index+=batchSize){
    // Consent is revalidated per batch: a revoke mid-run must stop the next external request.
    if(!(allowed=await pulseAllowed(workspaceId)))break;
    const batch=stale.slice(index,index+batchSize);
    const vectors=await embedTexts(batch.map(post=>(post.title+'\n'+post.body).trim()));
    await db.insert(pulseEmbeddings).values(batch.map((post,position)=>({workspaceId,feedbackId:post.id,model,contentHash:pulseEmbeddingHash(post.title,post.body),embedding:vectors[position]})))
      .onConflictDoUpdate({target:[pulseEmbeddings.workspaceId,pulseEmbeddings.feedbackId],set:{model,contentHash:sql`excluded.content_hash`,embedding:sql`excluded.embedding`,createdAt:new Date()}});
    embedded+=batch.length;
  }
  if(allowed&&posts.length<=2000)await db.delete(pulseEmbeddings).where(and(eq(pulseEmbeddings.workspaceId,workspaceId),notInArray(pulseEmbeddings.feedbackId,posts.map(post=>post.id))));
  return embedded;
}
