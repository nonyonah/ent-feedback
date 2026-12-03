'use server';

import {and, desc, eq} from 'drizzle-orm';
import {z} from 'zod';
import {requireAppUser} from '@/server/auth';
import {getDb} from '@/server/db/client';
import {pulseClusters, pulseDigests, pulseOverrides, workspaceAiSettings} from '@/server/db/schema';
import {requireWorkspaceRole} from '@/server/services/access';
import {getWorkspaceEntitlements} from '@/server/billing/access';
import {requireFeature} from '@/server/features';
import {runService, ServiceError} from '@/server/result';
import {consumeRateLimit} from '@/server/rate-limit';
import {readPulseClusters, refreshPulseClusters} from '@/server/pulse/data';
import {processPulseDigest, regeneratePulseDigest} from '@/server/pulse/job';

async function authorize(workspaceId:string,role:'member'|'admin'){
  requireFeature('pulse');
  const wid=z.uuid().parse(workspaceId),user=await requireAppUser();
  const membership=await requireWorkspaceRole(getDb(),{workspaceId:wid,userId:user.id,minimumRole:role});
  return {wid,user,membership};
}

export async function loadPulseAction(workspaceId:string){
  return runService(async()=>{
    const {wid,membership}=await authorize(workspaceId,'member');
    const [setting]=await getDb().select({enabled:workspaceAiSettings.pulseEnabled}).from(workspaceAiSettings).where(eq(workspaceAiSettings.workspaceId,wid));
    const entitled=(await getWorkspaceEntitlements(wid)).canPulse;
    const enabled=Boolean(setting?.enabled);
    const base={enabled,entitled,canManage:membership.role!=='member'};
    if(!enabled||!entitled)return {...base,clusters:[],digest:null};
    const clusters=await readPulseClusters(wid);
    const [digest]=await getDb().select({rendered:pulseDigests.rendered,status:pulseDigests.status,model:pulseDigests.model,payload:pulseDigests.payload,createdAt:pulseDigests.createdAt}).from(pulseDigests).where(eq(pulseDigests.workspaceId,wid)).orderBy(desc(pulseDigests.createdAt)).limit(1);
    return {...base,clusters,digest:digest??null};
  });
}

export async function savePulseConsentAction(workspaceId:string,enabled:boolean){
  return runService(async()=>{
    const {wid,user}=await authorize(workspaceId,'admin');
    const value=z.boolean().parse(enabled);
    if(value&&!(await getWorkspaceEntitlements(wid)).canPulse)throw new ServiceError('forbidden','Pulse requires Essentials.');
    await getDb().insert(workspaceAiSettings).values({workspaceId:wid,pulseEnabled:value,updatedByUserId:user.id}).onConflictDoUpdate({target:workspaceAiSettings.workspaceId,set:{pulseEnabled:value,updatedByUserId:user.id,updatedAt:new Date()}});
    return {enabled:value};
  });
}

export async function triggerPulseDigestAction(workspaceId:string){
  return runService(async()=>{
    const {wid,user}=await authorize(workspaceId,'admin');
    await consumeRateLimit('pulse:'+wid+':'+user.id,5,3600);
    const id=await regeneratePulseDigest(wid);
    await processPulseDigest(wid,id);
    return {id};
  });
}

export async function savePulseOverrideAction(workspaceId:string,clusterId:string,input:unknown){
  return runService(async()=>{
    const {wid}=await authorize(workspaceId,'admin'),id=z.uuid().parse(clusterId);
    const value=z.object({effort:z.union([z.literal(1),z.literal(2),z.literal(3)]),blocking:z.boolean()}).strict().parse(input);
    if(!(await getWorkspaceEntitlements(wid)).canPulse)throw new ServiceError('forbidden','Pulse requires Essentials.');
    const [cluster]=await getDb().select({id:pulseClusters.id}).from(pulseClusters).where(and(eq(pulseClusters.workspaceId,wid),eq(pulseClusters.id,id))).limit(1);
    if(!cluster)throw new ServiceError('not_found','Cluster not found.');
    await getDb().insert(pulseOverrides).values({workspaceId:wid,clusterId:id,...value}).onConflictDoUpdate({target:[pulseOverrides.workspaceId,pulseOverrides.clusterId],set:{...value,updatedAt:new Date()}});
    await refreshPulseClusters(wid);
    return value;
  });
}
