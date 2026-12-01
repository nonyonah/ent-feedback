# Ent maintenance Worker

This is a local implementation, not a completed cutover. It is disabled by default. Existing Postgres jobs remain authoritative. No deployment, database migration, queue creation, or customer send is performed by adding these files.

## Behavior

- `POST /enqueue` accepts exactly `{ "stage": "chat" }` (or another supported stage) with `Authorization: Bearer <ENQUEUE_TOKEN>`.
- Each queue delivery calls the existing Netlify maintenance route for one bounded stage. The route's total 60-second limit remains unchanged.
- A response must identify its stage and include `retryAfterSeconds`. The Worker does not interpret an arbitrary HTTP 200 as successful processing.
- Pending jobs and recoverable running leases return `retryAfterSeconds`, never replacing the database `run_at`. Delivery stages are re-run by every trigger, so their successor wake is queued only when it comes due inside the current cycle; anything further out is left to the trigger. Nightly and sweep stages run once or twice a day, so a successor may re-arm up to three long hops, and only while it still beats that stage's next scheduled run. Work already due keeps draining on short delays without spending that budget. That keeps a changelog entry due this afternoon publishing on time without letting a chain renew itself indefinitely. The `hops` counter stays in the queue message; the route is still posted exactly `{ "stage": ... }`. Every delay stays at or below 12 hours, under Free's 24-hour retention.
- Transport failures retry after five minutes, at most three retries, then go to a separate dead-letter queue. Database rows survive lost queue messages and DLQ expiry.
- One UTC cron, every 30 minutes, keeps the account inside Free's five-trigger cap and lets the compute sleep between runs. Every run drains delivery stages (notification, chat, integration, roadmap, trial) and registers follow-up wakes from Postgres. At 01:00 it adds classification and changelog, Monday 02:00 the weekly summary, and 03:00 the full sweep including lifecycle, prepaid and cleanup. Scheduling decisions live in `stagesFor()` so they are testable without Cloudflare.
- Delivery is at least once. Existing database leases and provider idempotency are retained; this does not claim exactly-once external delivery.

## Before enabling

1. Review the old pending backlog and approve an expiry policy before any scheduler can send customer messages. No rows have been expired by this change.
2. Configure Netlify `MAINTENANCE_ENQUEUE_URL=https://<worker-host>/enqueue` and `MAINTENANCE_ENQUEUE_TOKEN` matching the Worker secret. Job producers register bounded post-response wakes for notification, chat, integration, roadmap, trial, workspace cleanup, and scheduled changelog stages. Existing inline delivery remains in place during migration; the queue supplies backlog draining and retries. Wake transport failure does not roll back the customer action, and daily recovery must remain enabled.
3. Test bounded draining of large backlogs and cleanup/discovery stages. These stages retain existing batch limits; one daily call is not sufficient for arbitrary volumes.
4. Verify integration configuration and sender permissions in staging using approved test recipients only.

## Account setup (owner actions)

Run commands from `tools/notification-scheduler` after reviewing this change:

```sh
npm ci
npx wrangler login
npx wrangler queues create ent-maintenance
npx wrangler queues create ent-maintenance-dead-letter
npx wrangler secret put CRON_SECRET
npx wrangler secret put ENQUEUE_TOKEN
npx wrangler deploy
```

Use the existing Netlify `CRON_SECRET` unchanged: it also signs chat-image links. Generate a separate random enqueue token of at least 32 characters. Never paste either into chat or commit them. Verify `APP_ORIGIN` is the intended deployment before deploying. `ENABLED` remains `false`, so this deployment must not call Netlify or send emails.

After the backlog policy is approved and applied, set Netlify `MAINTENANCE_BACKLOG_REVIEWED=true`; selected-stage requests otherwise return 409 before running work. After staging acceptance, set `ENABLED=true` for the Worker and Netlify `MAINTENANCE_SCHEDULER=cloudflare` to make the hourly Netlify dispatcher a no-op. Do not disable the fallback earlier. Rolling back means disabling the Worker and unsetting that Netlify variable; existing Postgres rows remain intact.

The worker lives on its workers.dev hostname; a custom domain or Cloudflare zone is not required. The enqueue endpoint has no browser CORS support and is server-to-server only.

## Local checks

From the repository root:

```sh
node --import tsx --test tests/maintenance-stages.test.ts tests/notification-scheduler.test.ts tests/netlify-notification-scheduler.test.ts tools/notification-scheduler/worker.test.ts
npx tsc --noEmit
npx tsc -p tools/notification-scheduler/tsconfig.json
```

Tests mock outbound HTTP and queue bindings. They never contact Neon, Netlify, Sendbyte, or Cloudflare. Live delivery, deployed limits, and account billing remain separate acceptance checks.
