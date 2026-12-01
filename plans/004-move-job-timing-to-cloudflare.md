# 004 — Move job timing to Cloudflare

- **Status**: Phases 1–3 implemented locally and verified with mocked transports; activation, live staging, backlog policy and Phase 4 pending
- **Severity**: HIGH
- **Category**: Infrastructure cost and scale
- **Estimated scope**: one route refactor, one Worker script, one queue, plus two feature follow-ons

## Problem

Neon Free includes 100 CU-hours per project and suspends five minutes after the last query, so a database touched more often than every five minutes never sleeps and cannot fit the allowance.

Three things kept it awake:

- \`src/app/api/internal/notification-jobs/route.ts:18-43\` runs thirteen stages in a fixed order under one 60 s budget and reads no parameters, so no caller can target a stage.
- \`netlify/functions/notification-schedule.mjs:13\` scheduled every five minutes — exactly the suspend threshold.
- Board, chat, inbox and roadmap tabs polled every 3–15 s while open (\`src/components/feedback/feedback-provider.tsx:82\`, \`src/lib/chat/client.ts:11\`).

## Target

Cloudflare owns timing and fan-out; Neon stays the only source of truth; jobs keep their existing \`dedupeKey\` and lease semantics so nothing is double-sent.

---

## Phase 1 — Cadence (local implementation, production impact unverified)

Intervals and idle gates only. No infrastructure.

- Board refresh: 15 s fixed → 60 s while the tab has had interaction in the last 5 minutes, none otherwise.
- Shared poller: skips its round-trip after 5 minutes idle; default 3 s → 15 s; inbox list 5 s → 15 s; unread badge 15 s → 60 s.
- Netlify schedule: \`*/5\` → hourly, as the interim value until Phase 2 lands.

**Done when**: an idle browser produces no queries and Neon reaches scale-to-zero. Trade-offs accepted: boards up to 60 s stale for an active viewer, chat replies up to 15 s, emails up to an hour.

---

## Phase 2 — Stage selection and a Worker

**Repo**

1. Accept an optional stage list in the POST body of \`/api/internal/notification-jobs\`, keeping the no-argument call meaning "everything" so the current scheduler and any future caller stay compatible.
2. Run one selected stage per request, retaining Netlify's total 60-second limit; preserve the legacy full-run endpoint during migration.
3. Return per-stage results so the caller can distinguish "nothing due" from "failed".

**Cloudflare** (one Worker, one queue, one dead-letter queue)

4. One \`*/30 * * * *\` handler, because Free allows five cron triggers per account. Every run drains delivery stages; 01:00 UTC adds classification and changelog, Monday 02:00 the weekly summary, and 03:00 the full sweep. The decision function is \`stagesFor()\`, tested without Cloudflare.
5. \`queue\` handler: calls the route with the message's stages, acks on 2xx, retries on 5xx, \`max_retries\` 3 with a DLQ.
6. Secrets: \`CRON_SECRET\` shared with Netlify plus one token for future producers. No secret in the repo.

**Done when**: the Netlify schedule can be deleted, a manual cron invocation runs each stage, and a forced 503 produces exactly one retry and one DLQ message.

---

## Phase 3 — Event publishing (local implementation)

Job creators register a bounded post-response wake for notification, chat, integration, roadmap, trial, workspace-cleanup and scheduled-changelog stages. Publication is skipped entirely when the two Netlify variables are unset, is capped at 2 s, and a failure only logs — it never rolls back the customer action. Inline delivery is unchanged during migration, so the queue drains backlogs rather than replacing in-request sends.

7. When feedback, a comment, a status change or a chat escalation commits, publish a queue message from inside the existing \`after()\` block, with a 2 s timeout so Cloudflare can never fail a user action.
8. Delivery jobs (\`notification_email\`, \`chat_delivery\`, \`integration_delivery\`, \`roadmap_fanout\`) move to near-instant triggers; their rows and dedupe keys are unchanged.
9. Keep the hourly cron as the safety net for anything the queue drops.

**Done when**: a new comment produces its email in seconds with the queue consumer disabled from the cron path, and a duplicated message sends exactly one email.

---

## Phase 4 — Lens and Pulse on the same rails

10. Lens: uploads keep passing through the app so \`sanitizeImage\` stays the only decode path, then a queue message carries enrichment and notification. Image work never runs in a Worker.
11. Pulse: one message per workspace, jittered, from the weekly cron; reuse \`generateWeeklySummary\` for metrics and gate AI drafts behind the existing per-workspace setting and rate limit.
12. Add a per-workspace daily generation cap before Pulse ships, mirroring \`consumeRateLimit\` usage in \`src/server/actions/ai-feedback.ts\`.

**Done when**: both features run with no new infrastructure beyond one more cron and one more message type, and a stalled consumer cannot lose a digest.

---

## Boundaries

- No new job types for Phases 2–3, and no change to \`dedupeKey\` formats — those rows are the idempotency proof.
- No job data stored in Cloudflare; messages carry a stage list and, where needed, identifiers only.
- \`CRON_SECRET\` stays server-side on both platforms; never in a URL.
- Do not touch the demo components or the landing page.

## Verification

- **Mechanical**: \`npx tsc --noEmit\`; \`npx eslint\` on every changed file.
- **Route**: call the route with no body (full run), with one stage, and with an unknown stage; expect 200, 200 and 400.
- **Queue**: manual cron trigger per stage; force a route 503 and confirm one retry plus one dead-letter message; republish a duplicate and confirm one send.
- **Cost**: after Phase 2, Neon Monitoring should show idle hours at zero and a spike only during real use.
- **Done when**: the 5-minute Netlify schedule is gone from \`netlify/functions\`, and no path can wake the database while the product is idle.

## Open decisions

- Cloudflare account and zone ownership, and whether the Worker lives in this repository or its own.
- Lens upload path: direct-to-R2 from the widget (cheaper at volume, weaker sanitization) versus through the app (current guarantee).
- Whether Pulse is a paid entitlement or included, which decides where the generation cap is enforced.
