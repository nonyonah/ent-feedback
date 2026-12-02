import 'server-only';
import {sql} from 'drizzle-orm';
import type {Queryable} from '@/server/db/client';

/** Cosine distance between two request embeddings that counts as the same theme. */
export const semanticPulseDistance=0.18;

export async function readPulseSemanticPairs(db:Queryable,workspaceId:string,model:string){
  const result=await db.execute(sql`
    select a.feedback_id as source, b.feedback_id as target
    from pulse_embedding a
    join pulse_embedding b on b.workspace_id = a.workspace_id and b.model = a.model and a.feedback_id < b.feedback_id
    where a.workspace_id = ${workspaceId} and a.model = ${model}
      and vector_dims(a.embedding) = vector_dims(b.embedding)
      and (a.embedding <=> b.embedding) < ${semanticPulseDistance}
    limit 5000`);
  return (result.rows as {source:string;target:string}[]).map(row=>({source:row.source,target:row.target}));
}
