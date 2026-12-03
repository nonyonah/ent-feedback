import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { getDb } from '@/server/db/client';
import { attachments, boards, feedback, lensReports, lensSettings, users, workspaceMembers, workspaces } from '@/server/db/schema';
import { cleanExpiredLensReports } from '@/server/attachment-cleanup';
import { mcpFeedbackDetail } from '@/server/mcp/tools';

declare const global: typeof globalThis & {
  chatUser: typeof users.$inferSelect | null;
  chatImages?: Map<string, Uint8Array>;
};

export async function run() {
  const db = getDb();
  global.chatImages ??= new Map();
  const [user] = await db.insert(users).values({ clerkUserId: randomUUID() }).returning();
  global.chatUser = user;

  async function workspace(name: string) {
    const [row] = await db.insert(workspaces).values({ name, handle: name + '-' + randomUUID().slice(0, 8) }).returning();
    await db.insert(workspaceMembers).values({ workspaceId: row.id, userId: user.id, role: 'owner' });
    const [board] = await db.insert(boards).values({ workspaceId: row.id, name: 'Board', handle: 'board' }).returning();
    await db.insert(lensSettings).values({ workspaceId: row.id, enabled: true });
    return { workspaceId: row.id, boardId: board.id };
  }

  async function capture(scope: { workspaceId: string; boardId: string }, expiresAt: Date) {
    const [post] = await db.insert(feedback).values({
      workspaceId: scope.workspaceId,
      boardId: scope.boardId,
      title: 'Checkout button does nothing',
      body: 'Clicking pay leaves the spinner running.',
      category: 'bug',
    }).returning();
    const [file] = await db.insert(attachments).values({
      workspaceId: scope.workspaceId,
      feedbackId: post.id,
      storageKey: 'lens/' + post.id + '.webp',
      mimeType: 'image/webp',
      byteSize: 12,
      uploadedByUserId: user.id,
      status: 'attached',
      attachedAt: new Date(),
    }).returning();
    global.chatImages!.set(file.storageKey, new Uint8Array([1, 2, 3]));
    await db.insert(lensReports).values({
      workspaceId: scope.workspaceId,
      feedbackId: post.id,
      pageUrl: 'https://ent.test/checkout',
      pagePath: '/checkout',
      viewportW: 1280,
      viewportH: 800,
      selector: '#pay',
      elementText: 'Pay now',
      release: '2026.12.1',
      consoleErrors: ['TypeError: pay is not a function'],
      networkFailures: [{ method: 'POST', path: '/api/checkout', status: 500, durationMs: 812 }],
      fingerprint: 'f'.repeat(64),
      consentTechnical: true,
      expiresAt,
    });
    return { feedbackId: post.id, storageKey: file.storageKey };
  }

  const expired = await workspace('lens-expired');
  const kept = await workspace('lens-retained');
  const expiredReport = await capture(expired, new Date(Date.now() - 86_400_000));
  const keptReport = await capture(kept, new Date(Date.now() + 86_400_000));

  const counts = await cleanExpiredLensReports(5);
  assert.deepEqual(counts, { deleted: 1, failed: 0 }, 'only the expired capture is removed');
  assert.equal((await db.select().from(lensReports).where(eq(lensReports.feedbackId, expiredReport.feedbackId))).length, 0);
  assert.equal((await db.select().from(feedback).where(eq(feedback.id, expiredReport.feedbackId))).length, 0);
  assert.equal(global.chatImages!.has(expiredReport.storageKey), false, 'the screenshot object is deleted with the report');
  assert.equal((await db.select().from(lensReports).where(eq(lensReports.feedbackId, keptReport.feedbackId))).length, 1);
  assert.equal((await db.select().from(feedback).where(eq(feedback.id, keptReport.feedbackId))).length, 1, 'retention inside window keeps the request');

  const detail = await mcpFeedbackDetail(user.clerkUserId, kept.workspaceId, keptReport.feedbackId);
  assert.equal(detail.lens?.pagePath, '/checkout');
  assert.equal(detail.lens?.consoleErrors.length, 1);

  await assert.rejects(
    mcpFeedbackDetail(user.clerkUserId, expired.workspaceId, keptReport.feedbackId),
    'a report is never readable through another workspace',
  );
}
