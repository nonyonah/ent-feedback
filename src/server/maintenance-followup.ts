import 'server-only';
import {and,eq,inArray,isNull,lt,or,sql} from 'drizzle-orm';
import {getDb} from './db/client';
import {jobs,changelogEntries,attachments,chatUploads} from './db/schema';
import {aiProviderConfigured} from './ai/settings';
import type {MaintenanceStage} from '@/lib/maintenance-stages';

const types:Partial<Record<MaintenanceStage,string[]>>={notifications:['notification_email'],chat:['chat_delivery'],lifecycle:['lifecycle_email'],trial:['trial_email','prepaid_email'],integrations:['integration_delivery'],roadmap:['roadmap_fanout','roadmap_email'],changelog:['ai_shipped_changelog'],weekly:['ai_weekly_summary'],classification:['ai_feedback_classification'],workspaceFiles:['workspace_file_cleanup']};
export async function maintenanceFollowup(stage:MaintenanceStage,result:unknown){
 const value=result as Record<string,unknown>|undefined;
 if(value?.configured===false||value?.disabled===true||value?.enabled===false)return null;
 if((stage==='lifecycleQueue'||stage==='prepaidQueue')&&Number(value?.queued)>0)return 30;
 if(stage==='weekly'&&Number(value?.processed)>0)return 30;
 if(stage==='cleanup'){
  const [row]=await getDb().select({id:attachments.id}).from(attachments).where(and(eq(attachments.status,'pending'),lt(attachments.expiresAt,new Date()))).limit(1);
  return row?300:null;
 }
 if(stage==='chatUploads'){
  const [row]=await getDb().select({id:chatUploads.id}).from(chatUploads).where(or(eq(chatUploads.requestId,'00000000-0000-0000-0000-000000000000'),and(isNull(chatUploads.requestId),lt(chatUploads.createdAt,new Date(Date.now()-86400000))))).limit(1);
  return row?300:null;
 }
 let publication:Date|null=null;
 if(stage==='changelog'){
  const [row]=await getDb().select({next:sql<Date|null>`min(${changelogEntries.scheduledFor})`}).from(changelogEntries).where(eq(changelogEntries.status,'scheduled'));
  publication=row?.next??null;
 }
 const selected=stage==='changelog'&&!aiProviderConfigured()?undefined:types[stage];
 const delay=(date:Date)=>Math.min(43200,Math.max(30,Math.ceil((new Date(date).getTime()-Date.now())/1000)));
 if(!selected)return publication?delay(publication):null;
 const [row]=await getDb().select({next:sql<Date|null>`min(case when ${jobs.status} = 'running' then ${jobs.lockedAt} + interval '10 minutes' else ${jobs.runAt} end)`}).from(jobs).where(and(inArray(jobs.type,selected),or(and(eq(jobs.status,'pending'),stage==='workspaceFiles'?undefined:lt(jobs.attempts,jobs.maxAttempts)),eq(jobs.status,'running'))));
 const dates=[row?.next,publication].filter((date):date is Date=>Boolean(date));
 return dates.length?Math.min(...dates.map(delay)):null;
}
