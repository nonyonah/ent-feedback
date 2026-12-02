import 'server-only';
import {z} from 'zod';
import {getServerEnv} from '@/server/env';
import {boundedBody} from '@/server/connected-apps/security';

export const EMBEDDING_DIMENSIONS=1536;

const responseSchema=z.object({data:z.array(z.object({index:z.number().int().min(0),embedding:z.array(z.number().finite()).length(EMBEDDING_DIMENSIONS)})).min(1).max(128)});

/** The application decides what is embedded; the provider only turns text into vectors. */
export async function embedTexts(inputs:string[]):Promise<number[][]>{
 const env=getServerEnv();
 if(!env.AI_BASE_URL||!env.AI_API_KEY||!env.AI_EMBEDDING_MODEL)throw Error('Embedding provider is unavailable');
 if(!inputs.length||inputs.length>128)throw Error('Embedding batch must hold between 1 and 128 texts');
 const base=new URL(env.AI_BASE_URL);
 if(base.protocol!=='https:'||base.username||base.password||base.search||base.hash)throw Error('Invalid AI provider URL');
 const endpoint=new URL(base.href.replace(/\/$/,'')+'/embeddings');
 const response=await fetch(endpoint,{method:'POST',headers:{Authorization:'Bearer '+env.AI_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({model:env.AI_EMBEDDING_MODEL,input:inputs.map(text=>text.slice(0,6000))}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!response.ok||Number(response.headers.get('content-length')??0)>8000000)throw Error('Embedding provider request failed');
 const parsed=responseSchema.parse(JSON.parse(await boundedBody(response,8000000)));
 return [...parsed.data].sort((a,b)=>a.index-b.index).map(row=>row.embedding);
}
