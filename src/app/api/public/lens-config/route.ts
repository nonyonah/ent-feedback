import {and,eq} from 'drizzle-orm';
import {z} from 'zod';
import {features} from '@/lib/features';
import {getDb} from '@/server/db/client';
import {lensSettings,workspaces} from '@/server/db/schema';
import {limitFeedbackReadRequest} from '@/server/read-budget';
import {consumeRateLimit} from '@/server/rate-limit';
import {runService,toResponse} from '@/server/result';
import {publicLensConfig} from '@/server/lens/config';

export async function GET(request:Request){
  const result=await runService(async()=>{
    await limitFeedbackReadRequest();
    const project=z.string().trim().min(1).max(100).parse(new URL(request.url).searchParams.get('project'));
    await consumeRateLimit('lens-config:'+project,600,60);
    if(!features.lens)return publicLensConfig(false);
    const [row]=await getDb().select({settings:lensSettings}).from(workspaces)
      .leftJoin(lensSettings,and(eq(lensSettings.workspaceId,workspaces.id),eq(workspaces.handle,project)))
      .where(eq(workspaces.handle,project)).limit(1);
    return publicLensConfig(true,row?.settings??undefined);
  });
  if(!result.ok)return Response.json(publicLensConfig(false),{status:toResponse(result).status,headers:{'Cache-Control':'no-store','Access-Control-Allow-Origin':'*'}});
  return Response.json(result.data,{headers:{'Cache-Control':'public, max-age=15','Access-Control-Allow-Origin':'*'}});
}
