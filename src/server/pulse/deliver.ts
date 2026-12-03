import 'server-only';
import {and,desc,eq,gte,inArray,isNull,lt,sql} from 'drizzle-orm';
import {getDb} from '@/server/db/client';
import {getServerEnv} from '@/server/env';
import {integrationConnections,pulseDigests,users,workspaceAiSettings,workspaceMembers,workspaces} from '@/server/db/schema';
import {unseal} from '@/server/integration-crypto';
import {secretSchema} from '@/server/integrations';
import {slackApi} from '@/server/chat/slack';
import {sendPulseDigestEmail} from '@/server/email';
import {features} from '@/lib/features';
import {pulseAllowed} from './access';

export type PulseDigestDelivery='slack'|'email'|'skipped';

type DigestPayload={
  period?:{since?:string;until?:string};
  narratives?:{label?:string|null;explanation?:string[]}[];
  topClusters?:{id:string;label:string;members?:unknown[]}[];
  shipped?:{title:string}[];
};

const dayFormat=new Intl.DateTimeFormat('en',{month:'short',day:'numeric',timeZone:'UTC'});

export function pulseDigestWeekLabel(payload:DigestPayload){
  const since=payload.period?.since?new Date(payload.period.since):null;
  const until=payload.period?.until?new Date(payload.period.until):null;
  if(!since||!until||Number.isNaN(since.getTime())||Number.isNaN(until.getTime()))return 'the last seven days';
  const last=new Date(until.getTime()-86400000);
  return dayFormat.format(since)+' – '+dayFormat.format(last);
}

/** Citation markers are internal references; Slack and email read the text without them. */
function plain(value:string|null|undefined){
  return (value??'').replace(/\[cite:[^\]\r\n]+\]/g,'').replace(/\s+([.,;:!?])/g,'$1').replace(/\s{2,}/g,' ').trim();
}

function themes(payload:DigestPayload){
  const narrated=(payload.narratives??[]).flatMap(narrative=>{
    const label=plain(narrative.label);
    if(!label)return [];
    const detail=plain(narrative.explanation?.find(part=>plain(part)));
    return [detail?label+' — '+detail:label];
  });
  if(narrated.length)return narrated;
  return (payload.topClusters??[]).map(cluster=>{
    const count=cluster.members?.length??0;
    return (plain(cluster.label)||'Untitled theme')+(count?` (${count} report${count===1?'':'s'})`:'');
  });
}

export function pulseDigestText(payload:DigestPayload){
  const summary=themes(payload).slice(0,3);
  const shipped=(payload.shipped??[]).map(post=>post.title.trim()).filter(Boolean).slice(0,3);
  return {
    summary:summary.length?summary:['No themes stood out this week.'],
    shipped:shipped.length?'Shipped this week: '+shipped.join('; '):null,
  };
}

export function pulseDigestSlackBlocks(input:{headline:string;week:string;summary:string;shipped:string|null;url:string}){
  const blocks:Record<string,unknown>[]=[
    {type:'header',text:{type:'plain_text',text:input.headline.slice(0,150)}},
    {type:'context',elements:[{type:'plain_text',text:('Week of '+input.week).slice(0,2900)}]},
    {type:'section',text:{type:'plain_text',text:input.summary.slice(0,2900)}},
  ];
  if(input.shipped)blocks.push({type:'section',text:{type:'plain_text',text:input.shipped.slice(0,2900)}});
  blocks.push({type:'section',text:{type:'mrkdwn',text:`<${input.url}|Open in Ent>`}});
  return blocks;
}

export type PulseDeliveryTools={postToSlack:typeof slackApi;sendEmail:typeof sendPulseDigestEmail};

export async function deliverPulseDigest(workspaceId:string,digestId:string,{now=new Date(),tools}:{now?:Date;tools?:Partial<PulseDeliveryTools>}={}):Promise<PulseDigestDelivery>{
  const db=getDb();
  // Claim and authorization share one lock so a revoke cannot slip between the check and the send.
  const digest=await db.transaction(async tx=>{
    await tx.select().from(workspaceAiSettings).where(eq(workspaceAiSettings.workspaceId,workspaceId)).for('update');
    if(!await pulseAllowed(workspaceId,tx))return null;
    const [claimed]=await tx.update(pulseDigests).set({deliveredAt:now,deliveryAttempts:sql`${pulseDigests.deliveryAttempts} + 1`,updatedAt:now}).where(and(eq(pulseDigests.workspaceId,workspaceId),eq(pulseDigests.id,digestId),eq(pulseDigests.status,'completed'),isNull(pulseDigests.deliveredAt))).returning({id:pulseDigests.id,payload:pulseDigests.payload});
    return claimed??null;
  });
  if(!digest)return 'skipped';
  const release=()=>db.update(pulseDigests).set({deliveredAt:null,updatedAt:new Date()}).where(and(eq(pulseDigests.workspaceId,workspaceId),eq(pulseDigests.id,digestId)));
  const deliveryTools={postToSlack:tools?.postToSlack??slackApi,sendEmail:tools?.sendEmail??sendPulseDigestEmail};
  try{
    const delivered=await slackChannel(workspaceId,digestId,digest.payload as DigestPayload,deliveryTools).catch(()=>undefined)??await emailRecipients(workspaceId,digestId,digest.payload as DigestPayload,deliveryTools).catch(()=>undefined);
    if(!delivered)await release();
    return delivered??'skipped';
  }catch{
    await release();
    return 'skipped';
  }
}

export const deliveryAttemptLimit=24;

export async function deliverPendingPulseDigests(limit=2){
  if(!features.pulse)return 0;
  const db=getDb();
  const rows=await db.select({id:pulseDigests.id,workspaceId:pulseDigests.workspaceId}).from(pulseDigests)
    .innerJoin(workspaceAiSettings,and(eq(workspaceAiSettings.workspaceId,pulseDigests.workspaceId),eq(workspaceAiSettings.pulseEnabled,true)))
    .where(and(eq(pulseDigests.status,'completed'),isNull(pulseDigests.deliveredAt),lt(pulseDigests.deliveryAttempts,deliveryAttemptLimit),gte(pulseDigests.createdAt,new Date(Date.now()-30*86400000))))
    .orderBy(pulseDigests.deliveryAttempts,pulseDigests.createdAt).limit(Math.max(1,Math.min(5,limit)));
  let delivered=0;
  for(const row of rows){
    // A revoked or lapsed workspace stops its queued digests instead of sending them out.
    if(!await pulseAllowed(row.workspaceId)){
      await db.update(pulseDigests).set({status:'failed',updatedAt:new Date()}).where(and(eq(pulseDigests.workspaceId,row.workspaceId),eq(pulseDigests.id,row.id),eq(pulseDigests.status,'completed'),isNull(pulseDigests.deliveredAt)));
      continue;
    }
    if(await deliverPulseDigest(row.workspaceId,row.id)!=='skipped')delivered++;
  }
  return delivered;
}

async function digestContext(workspaceId:string,payload:DigestPayload){
  const env=getServerEnv();
  const [workspace]=await getDb().select({name:workspaces.name}).from(workspaces).where(eq(workspaces.id,workspaceId)).limit(1);
  if(!workspace)return null;
  const body=pulseDigestText(payload);
  return {
    workspace,
    ...body,
    week:pulseDigestWeekLabel(payload),
    url:new URL('/dashboard/pulse?workspace='+workspaceId,env.NEXT_PUBLIC_APP_URL).href,
  };
}

async function slackChannel(workspaceId:string,digestId:string,payload:DigestPayload,tools:PulseDeliveryTools):Promise<'slack'|undefined>{
  const env=getServerEnv();
  if(!env.INTEGRATION_ENCRYPTION_KEY)return;
  const db=getDb();
  const [connection]=await db.select().from(integrationConnections).where(and(eq(integrationConnections.workspaceId,workspaceId),eq(integrationConnections.provider,'slack'),eq(integrationConnections.scope,'workspace'),eq(integrationConnections.authorizationState,'connected'))).orderBy(desc(integrationConnections.updatedAt)).limit(1);
  if(!connection?.encryptedSecretRef)return;
  const secret=secretSchema.parse(unseal(connection.encryptedSecretRef,env.INTEGRATION_ENCRYPTION_KEY,workspaceId+':slack'));
  if(!connection.allowedChannels.includes(secret.channel))return;
  const context=await digestContext(workspaceId,payload);
  if(!context)return;
  const headline='Weekly digest · '+context.workspace.name;
  const summary=context.summary.join('\n');
  const blocks=pulseDigestSlackBlocks({headline,week:context.week,summary,shipped:context.shipped,url:context.url});
  await tools.postToSlack(secret.accessToken,'chat.postMessage',{channel:secret.channel,text:(headline+' · week of '+context.week+'\n'+summary).slice(0,3000),blocks,unfurl_links:false,unfurl_media:false,client_msg_id:digestId});
  return 'slack';
}

async function emailRecipients(workspaceId:string,digestId:string,payload:DigestPayload,tools:PulseDeliveryTools):Promise<'email'|undefined>{
  const env=getServerEnv();
  if(!env.SENDBYTE_API_KEY||!env.EMAIL_FROM)return;
  const db=getDb();
  const context=await digestContext(workspaceId,payload);
  if(!context)return;
  const recipients=await db.select({email:users.email}).from(workspaceMembers).innerJoin(users,eq(users.id,workspaceMembers.userId)).where(and(eq(workspaceMembers.workspaceId,workspaceId),eq(workspaceMembers.status,'active'),inArray(workspaceMembers.role,['owner','admin'])));
  const emails=[...new Set(recipients.map(recipient=>recipient.email).filter((email):email is string=>Boolean(email)))];
  if(!emails.length)return;
  const body=[...context.summary.map(line=>'• '+line),...(context.shipped?['\n'+context.shipped]:[])].join('\n');
  let failed=false;
  for(const email of emails){
    try{await tools.sendEmail({to:email,key:'pulse-digest:'+digestId+':'+email,subject:'Weekly digest · '+context.workspace.name,heading:'Your week in feedback',body,url:context.url,action:'Open Pulse'});}
    catch{failed=true;}
  }
  return failed?undefined:'email';
}
