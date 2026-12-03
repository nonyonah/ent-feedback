import "server-only";
import { and, asc, eq, lt, or } from "drizzle-orm";
import { getDb } from "@/server/db/client";
import { attachments, feedback, lensReplays, lensReports, rateLimits } from "@/server/db/schema";
import { deleteImage } from "@/server/storage";
import { getServerEnv } from "@/server/env";

export async function cleanExpiredAttachments(limit = 10) {
  const db = getDb();
  await db.delete(rateLimits).where(lt(rateLimits.expiresAt, new Date(Date.now() - 86_400_000)));
  const env = getServerEnv();
  const lens = await cleanExpiredLensReports(1);
  if (!env.R2_ACCOUNT_ID || !env.R2_ACCESS_KEY_ID || !env.R2_SECRET_ACCESS_KEY || !env.R2_BUCKET) return { configured: false, deleted: lens.deleted, failed: lens.failed };
  const counts = { configured: true, deleted: lens.deleted, failed: lens.failed };
  // Claim one expired row at a time. Linking the same row waits on this lock and
  // then rejects the missing record, so an upload cannot be attached as it expires.
  // The storage delete runs outside the transaction: holding a pooled
  // connection across a network call can exhaust the pool.
  for (let i = 0; i < Math.min(10, Math.max(1, limit)); i++) {
    const claimed = await db.transaction(async tx => {
      const [row] = await tx.select().from(attachments).where(and(eq(attachments.status, "pending"), lt(attachments.expiresAt, new Date())))
        .orderBy(asc(attachments.expiresAt), asc(attachments.id)).limit(1).for("update", { skipLocked: true });
      if (!row) return null;
      // Mark the row as expired while the lock is held so a concurrent link
      // cannot attach it, then delete the object and the row outside the lock.
      await tx.update(attachments).set({ status: "expired", updatedAt: new Date() }).where(eq(attachments.id, row.id));
      return { id: row.id, storageKey: row.storageKey };
    });
    if (!claimed) break;
    try {
      await deleteImage(claimed.storageKey);
      await db.delete(attachments).where(eq(attachments.id, claimed.id));
      counts.deleted++;
    } catch {
      // Keep the row for the next cleanup run; never lose its storage key.
      // Restore it to pending so the next run retries the same expired row.
      await db.update(attachments).set({ status: "pending", updatedAt: new Date() }).where(eq(attachments.id, claimed.id)).catch(() => {});
      counts.failed++;
    }
    if (counts.failed) break;
  }
  const replays=await cleanExpiredLensReplays(2);
  counts.deleted+=replays.deleted;
  counts.failed+=replays.failed;
  return counts;
}

/**
 * A Lens report past its retention window takes the screenshot it captured with
 * it, and nothing else. The request, its conversation and any other capture that
 * merged into it keep their own lifetimes. A failed storage delete keeps the
 * report for the next run so no object is ever orphaned.
 */
export async function cleanExpiredLensReports(limit = 1) {
  const db = getDb();
  const counts = { deleted: 0, failed: 0 };
  for (let i = 0; i < Math.min(10, Math.max(1, limit)); i++) {
    const claimed = await db.transaction(async tx => {
      const [row] = await tx.select({ id: lensReports.id, feedbackId: lensReports.feedbackId, workspaceId: lensReports.workspaceId, screenshotKey: lensReports.screenshotKey })
        .from(lensReports).where(lt(lensReports.expiresAt, new Date()))
        .orderBy(asc(lensReports.expiresAt), asc(lensReports.id)).limit(1).for("update", { skipLocked: true });
      return row ?? null;
    });
    if (!claimed) break;
    const replays=await db.select({id:lensReplays.id,key:lensReplays.objectKey}).from(lensReplays).where(and(eq(lensReplays.workspaceId,claimed.workspaceId),eq(lensReplays.lensReportId,claimed.id)));
    await db.update(feedback).set({guestName:null,guestEmail:null}).where(and(eq(feedback.workspaceId,claimed.workspaceId),eq(feedback.id,claimed.feedbackId)));
    await db.update(lensReports).set({reporterName:null,visitorLabel:null}).where(and(eq(lensReports.workspaceId,claimed.workspaceId),eq(lensReports.id,claimed.id)));
    let replayFailed=false;
    for(const replay of replays){
      try{
        await deleteImage(replay.key);
        await db.delete(lensReplays).where(and(eq(lensReplays.workspaceId,claimed.workspaceId),eq(lensReplays.id,replay.id)));
      }catch{replayFailed=true;break;}
    }
    if(replayFailed){counts.failed++;break;}
    if (claimed.screenshotKey) {
      try {
        await deleteImage(claimed.screenshotKey);
      } catch {
        counts.failed++;
        break;
      }
      // Only the object this report captured expires with it. A merge can move
      // another capture's screenshot onto the same request, and that one keeps
      // its own retention window.
      // The key is unique to the capture, and a merge can move its row onto another request.
      await db.delete(attachments).where(and(eq(attachments.workspaceId, claimed.workspaceId), eq(attachments.storageKey, claimed.screenshotKey)));
    }
    await db.delete(lensReports).where(and(eq(lensReports.workspaceId,claimed.workspaceId),eq(lensReports.id, claimed.id)));
    counts.deleted++;
  }
  return counts;
}

export async function cleanExpiredLensReplays(limit=2){
  const db=getDb(),now=new Date(),counts={deleted:0,failed:0};
  const candidates=await db.select({id:lensReplays.id,workspaceId:lensReplays.workspaceId}).from(lensReplays)
    .where(or(lt(lensReplays.expiresAt,now),and(eq(lensReplays.status,'pending'),lt(lensReplays.createdAt,new Date(now.getTime()-86400000)))))
    .orderBy(asc(lensReplays.expiresAt),asc(lensReplays.id)).limit(Math.min(10,Math.max(1,limit)));
  for(const candidate of candidates){
    const [row]=await db.select().from(lensReplays).where(and(eq(lensReplays.workspaceId,candidate.workspaceId),eq(lensReplays.id,candidate.id),or(lt(lensReplays.expiresAt,now),and(eq(lensReplays.status,'pending'),lt(lensReplays.createdAt,new Date(now.getTime()-86400000)))))).limit(1);
    if(!row)continue;
    try{
      await deleteImage(row.objectKey);
      await db.delete(lensReplays).where(and(eq(lensReplays.workspaceId,candidate.workspaceId),eq(lensReplays.id,candidate.id)));
      counts.deleted++;
    }catch{counts.failed++;}
  }
  return counts;
}
