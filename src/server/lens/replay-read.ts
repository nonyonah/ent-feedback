import 'server-only';
import {and,eq,gt,isNull} from 'drizzle-orm';
import type {Queryable} from '@/server/db/client';
import {feedback,lensReplays,lensReports,lensSettings} from '@/server/db/schema';

export async function findReadableLensReplay(db:Queryable,workspaceId:string,id:string,now=new Date()){
  const [row]=await db.select({key:lensReplays.objectKey,bytes:lensReplays.bytesCompressed}).from(lensReplays)
    .innerJoin(lensReports,and(eq(lensReports.workspaceId,lensReplays.workspaceId),eq(lensReports.id,lensReplays.lensReportId)))
    .innerJoin(feedback,and(eq(feedback.workspaceId,lensReports.workspaceId),eq(feedback.id,lensReports.feedbackId)))
    .innerJoin(lensSettings,and(eq(lensSettings.workspaceId,lensReplays.workspaceId),eq(lensSettings.enabled,true),eq(lensSettings.replayEnabled,true)))
    .where(and(eq(lensReplays.workspaceId,workspaceId),eq(lensReplays.id,id),eq(lensReplays.status,'linked'),gt(lensReplays.expiresAt,now),gt(lensReports.expiresAt,now),isNull(feedback.deletedAt),isNull(feedback.mergedIntoId))).limit(1);
  return row?.key===`lens/${workspaceId}/${id}.json.gz`?row:null;
}
