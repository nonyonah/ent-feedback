import 'server-only';
import {and,eq,inArray} from 'drizzle-orm';
import type {Queryable} from '@/server/db/client';
import {attachments,feedback,jobs,lensReplays,lensReports} from '@/server/db/schema';

export async function deleteFeedbackLensData(tx:Queryable,workspaceId:string,feedbackId:string){
  const reports=await tx.select({id:lensReports.id,key:lensReports.screenshotKey}).from(lensReports).where(and(eq(lensReports.workspaceId,workspaceId),eq(lensReports.feedbackId,feedbackId))).orderBy(lensReports.id).for('update');
  if(!reports.length)return 0;
  const replays=await tx.select({key:lensReplays.objectKey}).from(lensReplays).where(and(eq(lensReplays.workspaceId,workspaceId),inArray(lensReplays.lensReportId,reports.map(report=>report.id)))).for('update');
  const images=reports.flatMap(report=>report.key?[report.key]:[]);
  const keys=[...new Set([...images,...replays.map(replay=>replay.key)])];
  if(keys.length)await tx.insert(jobs).values(keys.map(storageKey=>({type:'workspace_file_cleanup',payload:{storageKey}})));
  if(images.length)await tx.delete(attachments).where(and(eq(attachments.workspaceId,workspaceId),inArray(attachments.storageKey,images)));
  await tx.update(feedback).set({guestName:null,guestEmail:null}).where(and(eq(feedback.workspaceId,workspaceId),eq(feedback.id,feedbackId)));
  await tx.delete(lensReports).where(and(eq(lensReports.workspaceId,workspaceId),eq(lensReports.feedbackId,feedbackId)));
  return keys.length;
}
