import 'server-only';
import {and,eq} from 'drizzle-orm';
import type {Queryable} from '@/server/db/client';
import type {FeedbackActor} from '@/server/feedback-access';
import {lensReplays} from '@/server/db/schema';
import {lensExpiry} from './reports';
import {ServiceError} from '@/server/result';

type Pending={workspaceId:string;status:string;expiresAt:Date;createdAt:Date;uploadedByUserId:string|null;guestActorId:string|null};

export function canLinkLensReplay(row:Pending,workspaceId:string,actor:Pick<FeedbackActor,'user'|'guestId'>,now:Date){
  return row.workspaceId===workspaceId&&row.status==='pending'&&row.expiresAt>now&&row.createdAt.getTime()+86400000>now.getTime()&&Boolean(actor.user?row.uploadedByUserId===actor.user.id:actor.guestId&&row.guestActorId===actor.guestId);
}

export async function linkLensReplay(tx:Queryable,workspaceId:string,actor:FeedbackActor,id:string,reportId:string,retentionDays:number,reportExpiresAt:Date,now:Date){
  const [row]=await tx.select().from(lensReplays).where(and(eq(lensReplays.workspaceId,workspaceId),eq(lensReplays.id,id))).for('update');
  if(!row||!canLinkLensReplay(row,workspaceId,actor,now))throw new ServiceError('forbidden','That replay is unavailable. Submit without it or record it again.');
  const expiresAt=new Date(Math.min(lensExpiry(now,retentionDays).getTime(),reportExpiresAt.getTime()));
  await tx.update(lensReplays).set({lensReportId:reportId,status:'linked',expiresAt}).where(and(eq(lensReplays.workspaceId,workspaceId),eq(lensReplays.id,id)));
}
