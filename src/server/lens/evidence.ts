import 'server-only';
import {and,eq,gt,isNull} from 'drizzle-orm';
import {attachments,feedback,lensReplays,lensReports,lensSettings} from '@/server/db/schema';
import type {Queryable} from '@/server/db/client';
import {lensBrowser} from '@/lib/lens-cursor';

export type LensEvidence = {
 pagePath: string;
 viewport: string;
 browser: string | null;
 release: string | null;
 selector: string | null;
 elementText: string | null;
 screenshotUrl: string | null;
 replay: boolean;
};

/**
 * What a reviewer needs to see the same thing the visitor saw. Replays stay
 * member-only, so this never returns a replay URL: it only says one exists.
 */
export async function lensEvidence(db:Queryable,input:{workspaceId:string;feedbackId:string;origin:string;now?:Date}):Promise<LensEvidence|null>{
 try{
  const now=input.now??new Date();
  const [report]=await db.select({pagePath:lensReports.pagePath,viewportW:lensReports.viewportW,viewportH:lensReports.viewportH,userAgent:lensReports.userAgent,release:lensReports.release,selector:lensReports.selector,elementText:lensReports.elementText,screenshotKey:lensReports.screenshotKey,reportId:lensReports.id,consentTechnical:lensReports.consentTechnical}).from(lensReports)
   .innerJoin(feedback,and(eq(feedback.workspaceId,lensReports.workspaceId),eq(feedback.id,lensReports.feedbackId)))
   .innerJoin(lensSettings,and(eq(lensSettings.workspaceId,lensReports.workspaceId),eq(lensSettings.enabled,true)))
   .where(and(eq(lensReports.workspaceId,input.workspaceId),eq(lensReports.feedbackId,input.feedbackId),gt(lensReports.expiresAt,now),isNull(feedback.deletedAt),isNull(feedback.mergedIntoId))).limit(1);
  if(!report)return null;
  const [shot]=report.screenshotKey?await db.select({id:attachments.id}).from(attachments).where(and(eq(attachments.workspaceId,input.workspaceId),eq(attachments.storageKey,report.screenshotKey),eq(attachments.feedbackId,input.feedbackId),eq(attachments.status,'attached'))).limit(1):[];
  const [replay]=await db.select({id:lensReplays.id}).from(lensReplays).where(and(eq(lensReplays.workspaceId,input.workspaceId),eq(lensReplays.lensReportId,report.reportId),eq(lensReplays.status,'linked'),gt(lensReplays.expiresAt,now))).limit(1);
  return {
   pagePath:report.pagePath,
   viewport:`${report.viewportW}×${report.viewportH}`,
   browser:lensBrowser(report.userAgent),
   release:report.release,
   selector:report.selector,
   elementText:report.elementText,
   screenshotUrl:shot?new URL('/api/attachments/'+shot.id,input.origin).href:null,
   replay:Boolean(replay),
  };
 }catch{return null;}
}

/** A compact, human-readable block for a Linear issue body. */
export function lensEvidenceText(evidence:LensEvidence){
 const rows=[['Page',evidence.pagePath],['Viewport',evidence.viewport],['Browser',evidence.browser],['Release',evidence.release],['Element',evidence.selector],['Text',evidence.elementText?evidence.elementText.slice(0,200):null]].filter((row): row is [string,string] => typeof row[1]==='string'&&row[1].length>0);
 const lines=['## Lens evidence',...rows.map(([label,value])=>'- '+label+': '+value)];
 if(evidence.screenshotUrl)lines.push('','![Lens screenshot]('+evidence.screenshotUrl+')');
 if(evidence.replay)lines.push('','A private session replay is attached in Ent. Replays open for workspace members only.');
 return lines.join('\n');
}
