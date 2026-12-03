"use server";
import {getWorkspaceEntitlements} from "@/server/billing/access";
import {revalidatePath} from "next/cache";
import {and,eq,isNull,sql} from 'drizzle-orm';
import {z} from 'zod';
import {requireAppUser} from '@/server/auth';
import {getDb} from '@/server/db/client';
import {workspaces,widgetSettings,notificationPreferences,lensSettings} from '@/server/db/schema';
import {features} from '@/lib/features';
import {lensSettingsInput} from '@/server/lens/config';
import {requireWorkspaceRole} from '@/server/services/access';
import {runService,ServiceError} from '@/server/result';
import {isUniqueViolation} from '@/server/db/errors';
import {normalizeWorkspaceName} from '@/lib/workspace-domain';
const id=z.string().uuid();
const branding=z.object({name:z.string().transform(normalizeWorkspaceName).pipe(z.string().min(2).max(60)),description:z.string().max(1000),accent:z.string().regex(/^#[0-9a-f]{6}$/i),logo:z.string().max(2_800_000).refine(value=>!value||/^https:\/\//.test(value)||/^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(value),'Choose a valid image.').refine(value=>!value.startsWith('data:')||Buffer.byteLength(value.split(',')[1]??'','base64')<=2*1024*1024,'Choose an image up to 2 MB.'),theme:z.enum(['dynamic','light','dark']),hideAttribution:z.boolean()});
const widget=z.object({enabled:z.boolean(),details:z.enum(['none','optional','required']),email:z.boolean(),name:z.boolean(),greeting:z.string().trim().max(160),replyTime:z.enum(['automatic','day','days','week']),submitNotice:z.boolean(),showChangelog:z.boolean()});
const preferences=z.object({newFeedback:z.boolean(),comments:z.boolean(),replies:z.boolean(),commentReactions:z.boolean(),feedbackReactions:z.boolean(),statusChanges:z.boolean().optional(),typeChanges:z.boolean().optional()});
export async function loadSettingsAction(workspaceId:string){return runService(async()=>{const user=await requireAppUser();const db=getDb();const membership=await requireWorkspaceRole(db,{workspaceId:id.parse(workspaceId),userId:user.id,minimumRole:'member'});const [widgets,prefs,lenses]=await Promise.all([db.select().from(widgetSettings).where(and(eq(widgetSettings.workspaceId,workspaceId),isNull(widgetSettings.boardId)))
  .limit(1),
  db.select().from(notificationPreferences).where(eq(notificationPreferences.userId,user.id)).limit(1),
  features.lens?db.select().from(lensSettings).where(eq(lensSettings.workspaceId,workspaceId)).limit(1):Promise.resolve([]),
 ]);const w=widgets[0],p=prefs[0],l=lenses[0];return {widget:w?{enabled:w.enabled,details:w.details,email:w.collectEmail,name:w.collectName,greeting:w.greeting,replyTime:w.replyTime,submitNotice:w.submitNotice,showChangelog:w.showChangelog}:null,notifications:p?{email:p.notificationEmail??'',newFeedback:p.newFeedback,comments:p.feedbackComments,replies:p.commentReplies,commentReactions:p.commentReactions,feedbackReactions:p.feedbackReactions,statusChanges:p.statusChanges,typeChanges:p.typeChanges}:null,lens:features.lens&&membership.role!=='member'?{enabled:l?.enabled??false,screenshotEnabled:l?.screenshotEnabled??true,consoleEnabled:l?.consoleEnabled??true,networkEnabled:l?.networkEnabled??true,maskSelectors:l?.maskSelectors??[],retentionDays:l?.retentionDays??90,replayEnabled:l?.replayEnabled??false,replayDefaultChecked:l?.replayDefaultChecked??false,replayRetentionDays:l?.replayRetentionDays??30}:null};});}
export async function saveBrandingAction(workspaceId:string,input:z.input<typeof branding>){return runService(async()=>{const user=await requireAppUser();const db=getDb();await requireWorkspaceRole(db,{workspaceId:id.parse(workspaceId),userId:user.id,minimumRole:'admin'});const entitlement=await getWorkspaceEntitlements(workspaceId);const v={...branding.parse(input),hideAttribution:entitlement.hideAttribution};const [existing]=await db.select({id:workspaces.id}).from(workspaces).where(and(sql`lower(regexp_replace(btrim(${workspaces.name}), '[[:space:]]+', ' ', 'g')) = lower(${v.name})`,sql`${workspaces.id} <> ${workspaceId}`)).limit(1);if(existing)throw new ServiceError('conflict','This workspace name already exists.');try{await db.update(workspaces).set({name:v.name,description:v.description,accentColor:v.accent,logoUrl:v.logo||null,theme:v.theme,hideAttribution:v.hideAttribution,updatedAt:new Date()}).where(eq(workspaces.id,workspaceId));}catch(error){if(isUniqueViolation(error))throw new ServiceError('conflict','This workspace name already exists.');throw error;}revalidatePath('/p/[project]','layout');revalidatePath('/embed','page');revalidatePath('/widget-preview','page');return v;});}
export async function saveWidgetSettingsAction(workspaceId:string,input:z.input<typeof widget>){return runService(async()=>{const user=await requireAppUser();const db=getDb();await requireWorkspaceRole(db,{workspaceId:id.parse(workspaceId),userId:user.id,minimumRole:'admin'});const v=widget.parse(input);const values={enabled:v.enabled,details:v.details,collectEmail:v.email,collectName:v.name,greeting:v.greeting,replyTime:v.replyTime,submitNotice:v.submitNotice,showChangelog:v.showChangelog,updatedAt:new Date()};await db.insert(widgetSettings).values({workspaceId,...values}).onConflictDoUpdate({target:widgetSettings.workspaceId,targetWhere:sql`${widgetSettings.boardId} is null`,set:values});return v;});}
/** The Widget page saves the widget row and the Lens row together, in one transaction. */
export async function saveWidgetPageSettingsAction(workspaceId:string,input:unknown){
 return runService(async()=>{
  const user=await requireAppUser();
  const db=getDb();
  await requireWorkspaceRole(db,{workspaceId:id.parse(workspaceId),userId:user.id,minimumRole:'admin'});
  const value=z.object({widget,lens:lensSettingsInput.optional()}).parse(input);
  const v=widget.parse(value.widget);
  const values={enabled:v.enabled,details:v.details,collectEmail:v.email,collectName:v.name,greeting:v.greeting,replyTime:v.replyTime,submitNotice:v.submitNotice,showChangelog:v.showChangelog,updatedAt:new Date()};
  const l=features.lens?value.lens:undefined;
  await db.transaction(async tx=>{
   await tx.insert(widgetSettings).values({workspaceId,...values}).onConflictDoUpdate({target:widgetSettings.workspaceId,targetWhere:sql`${widgetSettings.boardId} is null`,set:values});
   if(l){const lensValues={enabled:l.enabled,screenshotEnabled:l.screenshotEnabled,consoleEnabled:l.consoleEnabled,networkEnabled:l.networkEnabled,maskSelectors:l.maskSelectors,retentionDays:l.retentionDays,replayEnabled:l.replayEnabled??false,replayDefaultChecked:l.replayDefaultChecked??false,replayRetentionDays:l.replayRetentionDays??30,updatedAt:new Date()};await tx.insert(lensSettings).values({workspaceId,...lensValues}).onConflictDoUpdate({target:lensSettings.workspaceId,set:lensValues});}
  });
  revalidatePath('/embed','page');revalidatePath('/widget-preview','page');
  return {widget:v,lens:l??null};
 });
}
export async function saveNotificationSettingsAction(input:z.input<typeof preferences>){return runService(async()=>{const user=await requireAppUser();const v=preferences.parse(input);const values={newFeedback:v.newFeedback,feedbackComments:v.comments,commentReplies:v.replies,commentReactions:v.commentReactions,feedbackReactions:v.feedbackReactions,...(v.statusChanges===undefined?{}:{statusChanges:v.statusChanges}),...(v.typeChanges===undefined?{}:{typeChanges:v.typeChanges}),updatedAt:new Date()};await getDb().insert(notificationPreferences).values({userId:user.id,...values}).onConflictDoUpdate({target:notificationPreferences.userId,set:values});return v;});}

export async function loadNotificationSettingsAction(){return runService(async()=>{const user=await requireAppUser();const [p]=await getDb().select().from(notificationPreferences).where(eq(notificationPreferences.userId,user.id)).limit(1);return p?{email:p.notificationEmail??'',newFeedback:p.newFeedback,comments:p.feedbackComments,replies:p.commentReplies,commentReactions:p.commentReactions,feedbackReactions:p.feedbackReactions,statusChanges:p.statusChanges,typeChanges:p.typeChanges}:null;});}
