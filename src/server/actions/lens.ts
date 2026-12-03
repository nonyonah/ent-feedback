"use server";

import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, gt, isNull, ne } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/server/db/client';
import { requireAppUser } from '@/server/auth';
import { requireWorkspaceRole } from '@/server/services/access';
import { attachments, boards, feedback, lensReplays, lensReports, lensSettings, widgetSettings } from '@/server/db/schema';
import {lensBrowser,lensCursorIdentity} from '@/lib/lens-cursor';
import { linkAttachments } from '@/server/attachment-links';
import { sanitizeImage } from '@/server/image-validation';
import { deleteImage, putImage } from '@/server/storage';
import { publishActivity } from '@/server/activity';
import { feedbackActor, requireBoard } from '@/server/feedback-access';
import { wakeMaintenance } from '@/server/maintenance-wake';
import { consumeRateLimit } from '@/server/rate-limit';
import { limitFeedbackReadRequest } from '@/server/read-budget';
import { runService, ServiceError } from '@/server/result';
import { requireFeature } from '@/server/features';
import {
  lensExpiry,
  lensFingerprint,
  lensNetworkFailures,
  lensPage,
  lensSubmission,
  lensReporterKey,
  lensVisitorLabel,
} from '@/server/lens/reports';
import {lensSettingsInput} from '@/server/lens/config';
import {linkLensReplay} from '@/server/lens/replays';

/**
 * A visual bug report arrives as one request: a `bug` feedback row for the
 * board, its technical capture, and at most one screenshot attachment. The
 * workspace has to have Lens on, and a guest or member submits under the same
 * identity rules as any other post.
 */
export async function createLensReportAction(workspaceId: string, input: unknown, guestToken?: string) {
  return runService(async () => {
    requireFeature('lens');
    const wid = z.uuid().parse(workspaceId);
    const value = lensSubmission.parse(input);
    await limitFeedbackReadRequest();
    const who = await feedbackActor(wid, guestToken);
    await consumeRateLimit('lens:' + wid + ':' + (who.user?.id ?? who.guestId), 10, 60);
    const db = getDb();
    const [settings] = await db
      .select()
      .from(lensSettings)
      .where(eq(lensSettings.workspaceId, wid))
      .limit(1);
    if (!settings?.enabled) throw new ServiceError('forbidden', 'Visual bug reports are not enabled for this workspace.');
    const boardId = value.boardId ?? (await defaultBoard(wid));
    await requireBoard(wid, boardId);
    const page = lensPage(value.pageUrl);
    const consoleErrors = settings.consoleEnabled && value.consentTechnical ? value.consoleErrors : [];
    const networkFailures = settings.networkEnabled && value.consentTechnical ? lensNetworkFailures(value.networkFailures) : [];
    const fingerprint = lensFingerprint({ pagePath: page.pagePath, consoleErrors, networkFailures });
    const now = new Date();
    // Screenshots arrive as a data URL from the widget's own capture. They are
    // decoded once through sanitizeImage and stored before the transaction, so
    // no pooled connection is held across the storage call.
    const upload = value.imageData && settings.screenshotEnabled ? await (async () => {
      const image = await sanitizeImage(Buffer.from(value.imageData!.split(',')[1] ?? '', 'base64'));
      const key = 'lens/' + wid + '/' + randomUUID() + '.webp';
      await putImage(key, image.bytes);
      return { key, bytes: image.bytes, width: image.width, height: image.height };
    })().catch(() => { throw new ServiceError('validation', 'That screenshot could not be read. Try the capture again.'); }) : null;
    const report = await db.transaction(async tx => {
      const [current]=await tx.select().from(lensSettings).where(eq(lensSettings.workspaceId,wid)).for('update');
      if(!current?.enabled||current.updatedAt.getTime()!==settings.updatedAt.getTime())throw new ServiceError('conflict','Lens settings changed. Please try again.');
      if(value.replayId&&!current.replayEnabled)throw new ServiceError('forbidden','Replays are not enabled for this workspace.');
      const [widget] = await tx.select().from(widgetSettings).where(and(eq(widgetSettings.workspaceId, wid), isNull(widgetSettings.boardId))).limit(1);
      const reporterName = widget?.details !== 'none' && widget?.collectName ? value.name || null : null;
      const [created] = await tx
        .insert(feedback)
        .values({
          workspaceId: wid,
          boardId,
          authorUserId: who.user?.id ?? null,
          guestName: reporterName,
          guestEmail: value.email,
          category: 'bug',
          title: value.title,
          body: value.description,
        })
        .returning({ id: feedback.id });
      await publishActivity(tx, { type: 'new_feedback', workspaceId: wid, feedbackId: created.id, actorId: who.user?.id, eventId: created.id });
      const [capture]=await tx.insert(lensReports).values({
        screenshotKey: upload?.key ?? null,
        workspaceId: wid,
        feedbackId: created.id,
        reporterKey: lensReporterKey(wid, {userId:who.user?.id,guestId:who.guestId}),
        reporterName,
        visitorLabel: lensVisitorLabel(who.token??(/^[a-f0-9]{64}$/.test(guestToken??'')?guestToken:undefined)),
        pageUrl: page.pageUrl,
        pagePath: page.pagePath,
        viewportW: value.viewport.width,
        viewportH: value.viewport.height,
        userAgent: value.consentTechnical ? value.userAgent : null,
        selector: value.consentTechnical ? value.selector : null,
        elementText: value.consentTechnical ? value.elementText : null,
        elementBox: value.consentTechnical ? value.elementBox : null,
        release: value.consentTechnical ? value.release : null,
        consoleErrors,
        networkFailures,
        fingerprint,
        consentTechnical: value.consentTechnical,
        expiresAt: lensExpiry(now, settings.retentionDays),
      }).returning({id:lensReports.id,expiresAt:lensReports.expiresAt});
      let imageId=value.image&&settings.screenshotEnabled?value.image:undefined;
      if (upload) {
        imageId=randomUUID();
        await tx.insert(attachments).values({
          id: imageId,
          workspaceId: wid,
          storageKey: upload.key,
          mimeType: 'image/webp',
          byteSize: upload.bytes.length,
          width: upload.width,
          height: upload.height,
          uploadedByUserId: who.user?.id ?? null,
          guestActorId: who.guestId ?? null,
          status: 'pending',
          expiresAt: lensExpiry(now,1),
        });
      }
      await linkAttachments(tx,wid,who,imageId?[imageId]:[],{feedbackId:created.id});
      if(imageId&&!upload){
        const [image]=await tx.select({key:attachments.storageKey}).from(attachments).where(and(eq(attachments.workspaceId,wid),eq(attachments.id,imageId))).limit(1);
        await tx.update(lensReports).set({screenshotKey:image.key}).where(and(eq(lensReports.workspaceId,wid),eq(lensReports.id,capture.id)));
      }
      if(value.replayId)await linkLensReplay(tx,wid,who,value.replayId,capture.id,current.replayRetentionDays,capture.expiresAt,now);
      return { id: created.id };
    }).catch(async error => {
      if (upload) await deleteImage(upload.key).catch(() => {});
      throw error;
    });
    wakeMaintenance('notifications');
    return report;
  });
}

async function defaultBoard(workspaceId: string) {
  const [board] = await getDb()
    .select({ id: boards.id })
    .from(boards)
    .where(eq(boards.workspaceId, workspaceId))
    .orderBy(asc(boards.position))
    .limit(1);
  if (!board) throw new ServiceError('not_found', 'This workspace has no board for bug reports yet.');
  return board.id;
}

export async function loadLensReportAction(workspaceId: string, feedbackId: string) {
  return runService(async () => {
    requireFeature('lens');
    const wid = z.uuid().parse(workspaceId);
    const fid = z.uuid().parse(feedbackId);
    const user = await requireAppUser();
    await requireWorkspaceRole(getDb(), { workspaceId: wid, userId: user.id, minimumRole: 'member' });
    const [settings]=await getDb().select({enabled:lensSettings.enabled,replayEnabled:lensSettings.replayEnabled}).from(lensSettings).where(eq(lensSettings.workspaceId,wid)).limit(1);
    if(!settings?.enabled)return null;
    const [report] = await getDb()
      .select({
        id: lensReports.id,
        pageUrl: lensReports.pageUrl,
        pagePath: lensReports.pagePath,
        viewportW: lensReports.viewportW,
        viewportH: lensReports.viewportH,
        selector: lensReports.selector,
        elementText: lensReports.elementText,
        release: lensReports.release,
        consoleErrors: lensReports.consoleErrors,
        networkFailures: lensReports.networkFailures,
        consentTechnical: lensReports.consentTechnical,
        createdAt: lensReports.createdAt,
        expiresAt: lensReports.expiresAt,
        screenshotKey:lensReports.screenshotKey,
        elementBox:lensReports.elementBox,
        userAgent:lensReports.userAgent,
        reporterName:lensReports.reporterName,
        visitorLabel:lensReports.visitorLabel,
        reporterKey:lensReports.reporterKey,
        email:feedback.guestEmail,
      })
      .from(lensReports)
      .innerJoin(feedback,and(eq(feedback.workspaceId,lensReports.workspaceId),eq(feedback.id,lensReports.feedbackId)))
      .where(and(eq(lensReports.workspaceId, wid), eq(lensReports.feedbackId, fid),gt(lensReports.expiresAt,new Date()),isNull(feedback.deletedAt),isNull(feedback.mergedIntoId)))
      .limit(1);
    if(!report)return null;
    const [image]=report.screenshotKey?await getDb().select({id:attachments.id}).from(attachments).where(and(eq(attachments.workspaceId,wid),eq(attachments.storageKey,report.screenshotKey),eq(attachments.feedbackId,fid),eq(attachments.status,'attached'))).limit(1):[];
    const [replay]=settings.replayEnabled?await getDb().select({id:lensReplays.id,durationMs:lensReplays.durationMs}).from(lensReplays).where(and(eq(lensReplays.workspaceId,wid),eq(lensReplays.lensReportId,report.id),eq(lensReplays.status,'linked'),gt(lensReplays.expiresAt,new Date()))).limit(1):[];
    const {screenshotKey,userAgent,reporterName,visitorLabel,reporterKey,email,...context}=report;
    void screenshotKey;
    return {...context,screenshotId:image?.id??null,replay:replay??null,browser:lensBrowser(userAgent),cursor:lensCursorIdentity(reporterName,visitorLabel,email,reporterKey)};
  });
}

export async function loadSimilarLensReportsAction(workspaceId:string,feedbackId:string){
 return runService(async()=>{
  requireFeature('lens');const wid=z.uuid().parse(workspaceId),fid=z.uuid().parse(feedbackId),db=getDb(),user=await requireAppUser();
  await requireWorkspaceRole(db,{workspaceId:wid,userId:user.id,minimumRole:'member'});
  await consumeRateLimit('lens-similar:'+wid+':'+user.id,60,60);
  const [settings]=await db.select({enabled:lensSettings.enabled}).from(lensSettings).where(eq(lensSettings.workspaceId,wid)).limit(1);
  if(!settings?.enabled)return {items:[]};
  const [source]=await db.select({fingerprint:lensReports.fingerprint}).from(lensReports).innerJoin(feedback,and(eq(feedback.workspaceId,lensReports.workspaceId),eq(feedback.id,lensReports.feedbackId))).where(and(eq(lensReports.workspaceId,wid),eq(lensReports.feedbackId,fid),gt(lensReports.expiresAt,new Date()),isNull(feedback.deletedAt),isNull(feedback.mergedIntoId))).limit(1);
  if(!source)return {items:[]};
  const items=await db.selectDistinct({id:feedback.id,title:feedback.title,createdAt:feedback.createdAt}).from(lensReports).innerJoin(feedback,and(eq(feedback.workspaceId,lensReports.workspaceId),eq(feedback.id,lensReports.feedbackId))).where(and(eq(lensReports.workspaceId,wid),eq(lensReports.fingerprint,source.fingerprint),ne(lensReports.feedbackId,fid),gt(lensReports.expiresAt,new Date()),isNull(feedback.deletedAt),isNull(feedback.mergedIntoId))).orderBy(desc(feedback.createdAt),desc(feedback.id)).limit(10);
  return {items};
 });
}

export async function loadLensSettingsAction(workspaceId: string) {
  return runService(async () => {
    requireFeature('lens');
    const wid = z.uuid().parse(workspaceId);
    const user = await requireAppUser();
    await requireWorkspaceRole(getDb(), { workspaceId: wid, userId: user.id, minimumRole: 'admin' });
    const [settings] = await getDb().select().from(lensSettings).where(eq(lensSettings.workspaceId, wid)).limit(1);
    return settings
      ? {
          enabled: settings.enabled,
          screenshotEnabled: settings.screenshotEnabled,
          consoleEnabled: settings.consoleEnabled,
          networkEnabled: settings.networkEnabled,
          replayEnabled: settings.replayEnabled,
          replayDefaultChecked: settings.replayDefaultChecked,
          replayRetentionDays: settings.replayRetentionDays,
          maskSelectors: settings.maskSelectors,
          retentionDays: settings.retentionDays,
        }
      : { enabled: false, screenshotEnabled: true, consoleEnabled: true, networkEnabled: true, replayEnabled:false,replayDefaultChecked:false,replayRetentionDays:30, maskSelectors: [] as string[], retentionDays: 90 };
  });
}

/** A visitor needs the workspace's masks (and whether capture is on) before the host starts picking. */
export async function loadLensCaptureConfigAction(workspaceId: string) {
  return runService(async () => {
    requireFeature('lens');
    const wid = z.uuid().parse(workspaceId);
    const [settings] = await getDb().select({ enabled: lensSettings.enabled, maskSelectors: lensSettings.maskSelectors,replayEnabled:lensSettings.replayEnabled,replayDefaultChecked:lensSettings.replayDefaultChecked }).from(lensSettings).where(eq(lensSettings.workspaceId, wid)).limit(1);
    return { enabled: Boolean(settings?.enabled), maskSelectors: settings?.enabled?settings.maskSelectors:[],replayEnabled:Boolean(settings?.enabled&&settings.replayEnabled),replayDefaultChecked:Boolean(settings?.enabled&&settings.replayEnabled&&settings.replayDefaultChecked) };
  });
}

export async function saveLensSettingsAction(workspaceId: string, input: unknown) {
  return runService(async () => {
    requireFeature('lens');
    const wid = z.uuid().parse(workspaceId);
    const value = lensSettingsInput.parse(input);
    const user = await requireAppUser();
    await requireWorkspaceRole(getDb(), { workspaceId: wid, userId: user.id, minimumRole: 'admin' });
    await getDb()
      .insert(lensSettings)
      .values({ workspaceId: wid, ...value, updatedAt: new Date() })
      .onConflictDoUpdate({ target: lensSettings.workspaceId, set: { ...value, updatedAt: new Date() } });
    return value;
  });
}
