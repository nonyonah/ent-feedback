"use server";

import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/server/db/client';
import { boards, feedback, lensReports, lensSettings } from '@/server/db/schema';
import { linkAttachments } from '@/server/attachment-links';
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
} from '@/server/lens/reports';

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
    const consoleErrors = settings.consoleEnabled ? value.consoleErrors : [];
    const networkFailures = settings.networkEnabled ? lensNetworkFailures(value.networkFailures) : [];
    const fingerprint = lensFingerprint({ pagePath: page.pagePath, consoleErrors, networkFailures });
    const now = new Date();
    const report = await db.transaction(async tx => {
      const [created] = await tx
        .insert(feedback)
        .values({
          workspaceId: wid,
          boardId,
          authorUserId: who.user?.id ?? null,
          guestName: value.name,
          guestEmail: value.email,
          category: 'bug',
          title: value.title,
          body: value.description,
        })
        .returning({ id: feedback.id });
      await tx.insert(lensReports).values({
        workspaceId: wid,
        feedbackId: created.id,
        pageUrl: page.pageUrl,
        pagePath: page.pagePath,
        viewportW: value.viewport.width,
        viewportH: value.viewport.height,
        userAgent: value.userAgent,
        selector: value.selector,
        elementText: value.elementText,
        elementBox: value.elementBox,
        release: value.release,
        consoleErrors,
        networkFailures,
        fingerprint,
        consentTechnical: value.consentTechnical,
        expiresAt: lensExpiry(now, settings.retentionDays),
      });
      await linkAttachments(
        tx,
        wid,
        who,
        value.image && settings.screenshotEnabled ? [value.image] : [],
        { feedbackId: created.id },
      );
      return { id: created.id };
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
