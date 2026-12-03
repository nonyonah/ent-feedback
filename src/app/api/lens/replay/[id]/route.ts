import {z} from 'zod';
import {requireFeature} from '@/server/features';
import {requireAppUser} from '@/server/auth';
import {requireWorkspaceRole} from '@/server/services/access';
import {consumeRateLimit} from '@/server/rate-limit';
import {getDb} from '@/server/db/client';
import {getReplay} from '@/server/storage';
import {findReadableLensReplay} from '@/server/lens/replay-read';
import {runService,ServiceError,toResponse} from '@/server/result';

export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){
  const result=await runService(async()=>{
    requireFeature('lens');
    const workspaceId=z.uuid().parse(new URL(request.url).searchParams.get('workspace')).toLowerCase();
    const id=z.uuid().parse((await params).id).toLowerCase();
    const user=await requireAppUser(),db=getDb();
    await requireWorkspaceRole(db,{workspaceId,userId:user.id,minimumRole:'member'});
    await consumeRateLimit('lens-replay-read:'+workspaceId+':'+user.id,60,60);
    const row=await findReadableLensReplay(db,workspaceId,id);
    if(!row)throw new ServiceError('not_found','Replay is unavailable or expired.');
    const bytes=await getReplay(row.key);
    if(bytes.length!==row.bytes)throw new ServiceError('retryable','Replay could not be verified.');
    console.info('Lens replay accessed',{workspaceId,replayId:id,userId:user.id,accessedAt:new Date().toISOString()});
    return bytes;
  });
  const response=result.ok?new Response(new Uint8Array(result.data),{headers:{'Content-Type':'application/gzip','Content-Disposition':'attachment; filename="replay.json.gz"','Content-Security-Policy':"default-src 'none'; sandbox"}}):toResponse(result);
  response.headers.set('Cache-Control','no-store');response.headers.set('X-Content-Type-Options','nosniff');
  return response;
}
