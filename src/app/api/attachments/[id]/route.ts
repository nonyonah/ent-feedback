import {and,eq,gt,isNull,or} from 'drizzle-orm';
import {z} from 'zod';
import {getDb} from '@/server/db/client';
import {attachments,feedback,comments,lensReports} from '@/server/db/schema';
import {getImage} from '@/server/storage';
import {selectionCapture} from '@/server/lens/capture';
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){
 const {id}=await params;if(!z.uuid().safeParse(id).success)return new Response('Not found',{status:404});
 const [image]=await getDb().select({key:attachments.storageKey,workspaceId:attachments.workspaceId,feedbackId:feedback.id}).from(attachments)
 .leftJoin(comments,and(eq(comments.id,attachments.commentId),isNull(comments.deletedAt)))
 .innerJoin(feedback,and(or(eq(feedback.id,attachments.feedbackId),eq(feedback.id,comments.feedbackId)),eq(feedback.workspaceId,attachments.workspaceId),isNull(feedback.deletedAt)))
 .where(and(eq(attachments.id,id),eq(attachments.status,'attached'))).limit(1);
 if(!image)return new Response('Not found',{status:404});
 // Notifications ask for the captured element; the app keeps the whole page.
 const selection=new URL(request.url).searchParams.get('lens')==='selection';
 try{
  let bytes:Uint8Array=await getImage(image.key);
  if(selection){
   const [report]=await getDb().select({elementBox:lensReports.elementBox,viewportW:lensReports.viewportW,viewportH:lensReports.viewportH}).from(lensReports)
    .where(and(eq(lensReports.workspaceId,image.workspaceId),eq(lensReports.feedbackId,image.feedbackId),eq(lensReports.screenshotKey,image.key),gt(lensReports.expiresAt,new Date()))).limit(1);
   if(report)bytes=await selectionCapture(bytes,{box:report.elementBox as {x:number;y:number;width:number;height:number}|null,viewportW:report.viewportW,viewportH:report.viewportH});
  }
  const body=new Uint8Array(bytes.byteLength);body.set(bytes);
  return new Response(body,{headers:{'Content-Type':'image/webp','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});
 }catch{return new Response('Image unavailable',{status:503});}
}
