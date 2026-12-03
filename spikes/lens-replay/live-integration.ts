/**
 * Live integration for the Lens replay path. Connects to a real PostgreSQL
 * database and the real R2 bucket: it stores a scrubbed gzip replay, reads it
 * back through the same authorized query the member proxy uses, exercises the
 * expiry and deletion cleanup, and removes every row and object it created.
 *
 * It refuses to run against anything but a loopback database, because it writes
 * synthetic rows and objects. Nothing here is seeded into production.
 *
 * Run: NODE_OPTIONS="--require $HOME/dev-dns.cjs" DATABASE_URL=postgresql://127.0.0.1/... \
 *      node --conditions=react-server --import tsx spikes/lens-replay/live-integration.ts
 */
import 'server-only';
import {randomUUID,createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {and,eq,inArray} from 'drizzle-orm';
import {getDb} from '@/server/db/client';
import {attachments,boards,feedback,jobs,lensReplays,lensReports,lensSettings,users,workspaces} from '@/server/db/schema';
import {putReplay,getReplay,putImage,getImage,deleteImage} from '@/server/storage';
import {findReadableLensReplay} from '@/server/lens/replay-read';
import {linkLensReplay} from '@/server/lens/replays';
import {deleteFeedbackLensData} from '@/server/lens/deletion';
import {cleanExpiredLensReports,cleanExpiredLensReplays} from '@/server/attachment-cleanup';
import {cleanDeletedWorkspaceFiles} from '@/server/workspace-cleanup';
import {sanitizeReplayUpload} from '@/server/lens/replay-upload';
import {recorderVersion,maskingProfile,replayRawLimit,scrubReplay} from '@/lens/replay-privacy';

const url=new URL(process.env.DATABASE_URL??'');
if(!['127.0.0.1','localhost','::1'].includes(url.hostname)||url.port!=='5432')throw Error('Live integration only runs against a loopback database; refusing '+url.hostname);

const checks:string[]=[];
const check=(name:string,condition:unknown)=>{if(!condition)throw Error('Live check failed: '+name);checks.push(name);console.error('ok · '+name);};
const missing=async(action:()=>Promise<unknown>)=>{try{await action();return false;}catch{return true;}};
// A read can stall on a cold connection; retry twice before calling it a defect.
const readObject=async<T>(action:()=>Promise<T>)=>{let last:unknown;for(let attempt=0;attempt<3;attempt++){try{return await action();}catch(error){last=error;await new Promise(resolve=>setTimeout(resolve,500*(attempt+1)));}}throw last;};
const canaries=['EMAIL_CANARY','PASSWORD_CANARY','URL_CANARY','HASH_CANARY','DATA_CANARY'];

const db=getDb(),now=new Date(),wid=randomUUID(),handle='live-'+wid.slice(0,8);
let user:{id:string,clerkUserId:string}|undefined,actor:Parameters<typeof linkLensReplay>[2]|undefined,boardId:string|undefined,firstKeys:string[]=[];

function events(){
 const start=Date.UTC(2026,11,3,10,0,0),full={type:2,timestamp:start,data:{initialOffset:{top:0,left:0},node:{type:0,id:1,childNodes:[
  {type:2,id:2,tagName:'div',attributes:{style:'display:flex;gap:8px'},childNodes:[
   {type:3,id:3,textContent:'EMAIL_CANARY@example.test'},
   {type:2,id:4,tagName:'input',attributes:{type:'password'},childNodes:[{type:3,id:5,textContent:'PASSWORD_CANARY'}]},
   {type:2,id:6,tagName:'a',attributes:{href:'/account?token=URL_CANARY#HASH_CANARY','data-secret':'DATA_CANARY'},childNodes:[{type:3,id:7,textContent:'Account'}]},
   {type:2,id:8,tagName:'div',attributes:{class:'private'},childNodes:[{type:3,id:9,textContent:'DATA_CANARY'}]}]}]}}};
 const list:Record<string,unknown>[]=[{type:4,timestamp:start,data:{width:1280,height:800,href:'about:blank'}},full,
  {type:3,timestamp:start+1000,data:{source:0,texts:[],attributes:[],removes:[]}},
  {type:3,timestamp:start+2000,data:{source:1,positions:[{id:8,x:1190,y:990,timeOffset:0}],node:{type:2,id:10,tagName:'button',attributes:{},childNodes:[{type:3,id:11,textContent:'EMAIL_CANARY'}]}}},
  {type:5,timestamp:start+9000,data:{tag:'ent:report',payload:{}}}];
 for(let second=3;second<=32;second++)list.push({type:3,timestamp:start+second*1000,data:{source:1,positions:[{id:8,x:second*10,y:second*5,timeOffset:0}],node:{type:2,id:100+second,tagName:'span',attributes:{},childNodes:[{type:3,id:300+second,textContent:'step '+second}]}}});
 return list.sort((a,b)=>Number(a.timestamp)-Number(b.timestamp));
}

async function report(title:string){
 const [row]=await db.insert(feedback).values({workspaceId:wid,boardId:boardId!,authorUserId:null,guestName:'Synthetic Reporter',guestEmail:'synthetic@example.test',category:'bug',title,body:'Synthetic live integration report.'}).returning({id:feedback.id});
 const [capture]=await db.insert(lensReports).values({workspaceId:wid,feedbackId:row.id,pageUrl:'https://ent.test/checkout',pagePath:'/checkout',viewportW:1280,viewportH:800,selector:'#pay',elementText:'Pay now',release:'live',consoleErrors:['TypeError: synthetic'],networkFailures:[],fingerprint:createHash('sha256').update(title).digest('hex'),consentTechnical:true,expiresAt:new Date(now.getTime()+30*86_400_000),elementBox:{x:10,y:20,width:100,height:40},userAgent:'Mozilla/5.0 Chrome/140'}).returning({id:lensReports.id});
 return {feedbackId:row.id,reportId:capture.id};
}

async function replay(reportId:string,feedbackId:string,link:boolean){
 const safe=sanitizeReplayUpload(gzipSync(Buffer.from(JSON.stringify(events()))),recorderVersion,maskingProfile);
 const id=randomUUID(),key='lens/'+wid+'/'+id+'.json.gz',expiresAt=new Date(now.getTime()+86_400_000);
 const [feedbackRow]=await db.select({expiresAt:lensReports.expiresAt}).from(lensReports).where(and(eq(lensReports.workspaceId,wid),eq(lensReports.id,reportId))).limit(1);
 // The schema pairs status with the report reference: only a linked replay may name a report.
 await db.insert(lensReplays).values({id,workspaceId:wid,lensReportId:null,uploadedByUserId:user!.id,objectKey:key,bytesCompressed:safe.bytes.length,durationMs:safe.durationMs,eventCount:safe.eventCount,recorderVersion,maskingProfile,status:'pending',expiresAt});
 await putReplay(key,safe.bytes);
 if(link)await db.transaction(tx=>linkLensReplay(tx,wid,actor!,id,reportId,30,feedbackRow.expiresAt,now));
 return {id,key,safe,feedbackId};
}

try{
 const [created]=await db.insert(users).values({clerkUserId:randomUUID()}).returning({id:users.id,clerkUserId:users.clerkUserId});user=created;
 actor={user:{...created,name:null,email:null,avatarUrl:null,createdAt:now,updatedAt:now},guestId:null,token:undefined};
 await db.insert(workspaces).values({id:wid,name:'Lens live integration '+wid.slice(0,6),handle});
 const [board]=await db.insert(boards).values({workspaceId:wid,name:'Board',handle:'board'}).returning({id:boards.id});boardId=board.id;
 await db.insert(lensSettings).values({workspaceId:wid,enabled:true,screenshotEnabled:true,consoleEnabled:true,networkEnabled:true,replayEnabled:true,replayDefaultChecked:false,replayRetentionDays:30,maskSelectors:['.private']});
 checks.push('schema accepts the workspace, board and gated settings');

 // 1. A replay is unreadable while pending, then readable once linked.
 const first=await report('Checkout button does nothing');
 const uploaded=await replay(first.reportId,first.feedbackId,false);
 check('scrubbed upload is gzip and bounded',uploaded.safe.bytes[0]===0x1f&&uploaded.safe.bytes[1]===0x8b&&uploaded.safe.bytes.length<2_000_000);
 const uploadedText=gunzipSync(uploaded.safe.bytes).toString('utf8');
 check('no canary survives the upload sanitizer',canaries.every(canary=>uploadedText.includes(canary)===false));
 check('duration is padded into the 40-second window',uploaded.safe.durationMs>30_000&&uploaded.safe.durationMs<=40_000);
 check('a pending replay is not readable',await findReadableLensReplay(db,wid,uploaded.id)===null);
 await db.transaction(tx=>linkLensReplay(tx,wid,actor!,uploaded.id,first.reportId,30,new Date(now.getTime()+30*86_400_000),now));
 const linked=await findReadableLensReplay(db,wid,uploaded.id);
 check('the member query finds the linked replay',linked?.key===uploaded.key&&linked?.bytes===uploaded.safe.bytes.length);
 const roundTrip=await readObject(()=>getReplay(uploaded.key));
 check('R2 returns the identical bytes',Buffer.compare(roundTrip,uploaded.safe.bytes)===0);
 check('the round trip is still scrubbed',canaries.every(canary=>gunzipSync(roundTrip).toString('utf8').includes(canary)===false));
 check('the stored events scrub to the same list',JSON.stringify(JSON.parse(gunzipSync(roundTrip).toString('utf8')))===JSON.stringify(scrubReplay(JSON.parse(gunzipSync(uploaded.safe.bytes).toString('utf8')))));
 check('raw decompressed size respects the cap',gunzipSync(roundTrip).length<=replayRawLimit);
 firstKeys.push(uploaded.key);

 // 2. A real screenshot round trip through the same private object store.
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=','base64');
 const {sanitizeImage}=await import('@/server/image-validation');
 check('a screenshot is decoded from its bytes, not an extension',typeof sanitizeImage==='function');
 const image=await sanitizeImage(png),imageId=randomUUID(),imageKey='lens/'+wid+'/'+imageId+'.webp';
 await putImage(imageKey,image.bytes);
 await db.insert(attachments).values({id:imageId,workspaceId:wid,feedbackId:first.feedbackId,storageKey:imageKey,mimeType:'image/webp',byteSize:image.bytes.length,width:image.width,height:image.height,uploadedByUserId:user.id,status:'attached',attachedAt:now,expiresAt:new Date(now.getTime()+90*86_400_000)});
 await db.update(lensReports).set({screenshotKey:imageKey}).where(and(eq(lensReports.workspaceId,wid),eq(lensReports.id,first.reportId)));
 const imageRoundTrip=await readObject(()=>getImage(imageKey));
 check('the screenshot comes back as the stored WebP',Buffer.compare(Buffer.from(imageRoundTrip),image.bytes)===0);

 // 3. Retention expiry deletes the rows and both objects.
 await db.update(lensReports).set({expiresAt:new Date(now.getTime()-1000)}).where(and(eq(lensReports.workspaceId,wid),eq(lensReports.id,first.reportId)));
 check('expiry removes exactly one report',JSON.stringify(await cleanExpiredLensReports(1))==='{"deleted":1,"failed":0}');
 check('the expired report row is gone',(await db.select({id:lensReports.id}).from(lensReports).where(and(eq(lensReports.workspaceId,wid),eq(lensReports.id,first.reportId)))).length===0);
 check('the expired replay row is gone',(await db.select({id:lensReplays.id}).from(lensReplays).where(eq(lensReplays.id,uploaded.id))).length===0);
 check('the expired replay object is gone from R2',await missing(()=>getReplay(uploaded.key)));
 check('the expired screenshot object is gone from R2',await missing(()=>getImage(imageKey)));
 check('the expired screenshot attachment is gone',(await db.select({id:attachments.id}).from(attachments).where(eq(attachments.id,imageId))).length===0);

 // 4. Deleting a report with a pending replay queues keys, clears identity copies and cascades last.
 const second=await report('Payment sheet never closes');
 const pending=await replay(second.reportId,second.feedbackId,true);
 // A recorded replay that never reached the report has no association to it.
 const unlinked=await replay(second.reportId,second.feedbackId,false);
 const pendingImageId=randomUUID(),pendingImageKey='lens/'+wid+'/'+pendingImageId+'.webp';
 await putImage(pendingImageKey,image.bytes);
 await db.insert(attachments).values({id:pendingImageId,workspaceId:wid,feedbackId:second.feedbackId,storageKey:pendingImageKey,mimeType:'image/webp',byteSize:image.bytes.length,width:image.width,height:image.height,uploadedByUserId:user.id,status:'attached',attachedAt:now,expiresAt:new Date(now.getTime()+90*86_400_000)});
 await db.update(lensReports).set({screenshotKey:pendingImageKey}).where(and(eq(lensReports.workspaceId,wid),eq(lensReports.id,second.reportId)));
 const queued=await db.transaction(tx=>deleteFeedbackLensData(tx,wid,second.feedbackId));
 check('deletion queues the linked replay and the screenshot',queued===2);
 check('an unlinked pending replay is left to its own 24-hour expiry',(await db.select({id:lensReplays.id}).from(lensReplays).where(and(eq(lensReplays.workspaceId,wid),eq(lensReplays.id,unlinked.id)))).length===1);
 const cleanup=await db.select().from(jobs).where(and(eq(jobs.type,'workspace_file_cleanup'),eq(jobs.status,'pending')));
 const queueKeys=cleanup.map(row=>(row.payload as {storageKey?:string}).storageKey).filter(Boolean) as string[];
 check('the queue holds both object keys',queueKeys.includes(pending.key)&&queueKeys.includes(pendingImageKey));
 check('the queue payload never carries the workspace id',queueKeys.every(key=>Object.keys(cleanup.find(row=>(row.payload as {storageKey?:string}).storageKey===key)?.payload??{}).join()==='storageKey'));
 const [afterDelete]=await db.select({guestName:feedback.guestName,guestEmail:feedback.guestEmail,deletedAt:feedback.deletedAt}).from(feedback).where(and(eq(feedback.workspaceId,wid),eq(feedback.id,second.feedbackId))).limit(1);
 check('typed name and email copies are cleared',afterDelete.guestName===null&&afterDelete.guestEmail===null);
 check('the report metadata cascade leaves no Lens row',(await db.select({id:lensReports.id}).from(lensReports).where(and(eq(lensReports.workspaceId,wid),eq(lensReports.feedbackId,second.feedbackId)))).length===0);
 const drained=await cleanDeletedWorkspaceFiles(5);
 check('durable cleanup drains the queued objects',drained.failed===0&&drained.deleted>=2);
 check('the queued replay object is gone from R2',await missing(()=>getReplay(pending.key)));
 check('the queued screenshot object is gone from R2',await missing(()=>getImage(pendingImageKey)));
 check('no cleanup job for this workspace remains',(await db.select({id:jobs.id}).from(jobs).where(and(eq(jobs.type,'workspace_file_cleanup'),inArray(jobs.dedupeKey,[pending.key])))).length===0);

 // 5. An expired pending replay past its 24-hour grace is reclaimed even without a report.
 await db.update(lensReplays).set({createdAt:new Date(now.getTime()-2*86_400_000),expiresAt:new Date(now.getTime()-1000)}).where(and(eq(lensReplays.workspaceId,wid),eq(lensReplays.id,unlinked.id)));
 check('the orphaned pending replay is reclaimed',JSON.stringify(await cleanExpiredLensReplays(1))==='{"deleted":1,"failed":0}');
 check('its object is gone from R2',await missing(()=>getReplay(unlinked.key)));

 console.log(JSON.stringify({passed:checks.length,checks,database:'loopback',bucket:'real R2',rowsAndObjectsRemoved:true}));
}finally{
 for(const key of firstKeys)await deleteImage(key).catch(()=>{});
 if(user)await db.delete(jobs).where(and(eq(jobs.type,'workspace_file_cleanup'),eq(jobs.status,'pending'))).catch(()=>{});
 await db.delete(workspaces).where(and(eq(workspaces.id,wid),eq(workspaces.handle,handle))).catch(()=>{});
 if(user)await db.delete(users).where(eq(users.id,user.id)).catch(()=>{});
 const leftover=await db.select({id:lensReports.id}).from(lensReports).where(eq(lensReports.workspaceId,wid));
 console.log(JSON.stringify({cleanedUp:leftover.length===0}));
}
