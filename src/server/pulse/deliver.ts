import 'server-only';
import {and,desc,eq,inArray,isNull} from 'drizzle-orm';
import {getDb} from '@/server/db/client';
import {getServerEnv} from '@/server/env';
import {integrationConnections,pulseDigests,users,workspaceMembers,workspaces} from '@/server/db/schema';
import {unseal} from '@/server/integration-crypto';
import {secretSchema} from '@/server/integrations';
import {slackApi} from '@/server/chat/slack';
import {sendPulseDigestEmail} from '@/server/email';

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

function themes(payload:DigestPayload){
  const narrated=(payload.narratives??[]).flatMap(narrative=>{
    const label=narrative.label?.trim();
    if(!label)return [];
    const detail=narrative.explanation?.map(part=>part.trim()).filter(Boolean)[0];
    return [detail?label+' — '+detail:label];
  });
  if(narrated.length)return narrated;
  return (payload.topClusters??[]).map(cluster=>{
    const count=cluster.members?.length??0;
    return (cluster.label?.trim()||'Untitled theme')+(count?` (${count} report${count===1?'':'s'})`:'');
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

export async function deliverPulseDigest(workspaceId:string,digestId:string,now=new Date()):Promise<PulseDigestDelivery>{
  const db=getDb();
  const [digest]=await db.update(pulseDigests).set({deliveredAt:now,updatedAt:now}).where(and(eq(pulseDigests.workspaceId,workspaceId),eq(pulseDigests.id,digestId),eq(pulseDigests.status,'completed'),isNull(pulseDigests.deliveredAt))).returning({id:pulseDigests.id,payload:pulseDigests.payload});
  if(!digest)return 'skipped';
  const release=()=>db.update(pulseDigests).set({deliveredAt:null,updatedAt:new Date()}).where(and(eq(pulseDigests.workspaceId,workspaceId),eq(pulseDigests.id,digestId)));
  try{
    const delivered=await deliverToSlack(workspaceId,digestId,digest.payload as DigestPayload)??await deliverByEmail(workspaceId,digestId,digest.payload as DigestPayload);
    if(!delivered)await release();
    return delivered??'skipped';
  }catch{
    await release();
    return 'skipped';
  }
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

async function deliverToSlack(workspaceId:string,digestId:string,payload:DigestPayload):Promise<'slack'|undefined>{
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
  await slackApi(secret.accessToken,'chat.postMessage',{channel:secret.channel,text:(headline+' · week of '+context.week+'\n'+summary).slice(0,3000),blocks,unfurl_links:false,unfurl_media:false,client_msg_id:digestId});
  return 'slack';
}

async function deliverByEmail(workspaceId:string,digestId:string,payload:DigestPayload):Promise<'email'|undefined>{
  const env=getServerEnv();
  if(!env.SENDBYTE_API_KEY||!env.EMAIL_FROM)return;
  const db=getDb();
  const context=await digestContext(workspaceId,payload);
  if(!context)return;
  const recipients=await db.select({email:users.email}).from(workspaceMembers).innerJoin(users,eq(users.id,workspaceMembers.userId)).where(and(eq(workspaceMembers.workspaceId,workspaceId),eq(workspaceMembers.status,'active'),inArray(workspaceMembers.role,['owner','admin'])));
  const emails=[...new Set(recipients.map(recipient=>recipient.email).filter((email):email is string=>Boolean(email)))];
  if(!emails.length)return;
  const body=[...context.summary.map(line=>'• '+line),...(context.shipped?['\n'+context.shipped]:[])].join('\n');
  for(const email of emails)await sendPulseDigestEmail({to:email,key:'pulse-digest:'+digestId+':'+email,subject:'Weekly digest · '+context.workspace.name,heading:'Your week in feedback',body,url:context.url,action:'Open Pulse'});
  return 'email';
}
