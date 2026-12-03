# Lens Phase 4: authenticated proxy, dashboard player and deletion

## Replay cursor follow-up

The replay now uses a Figma-inspired outlined pointer with a colored name pill. It keeps the existing deterministic eight-slot palette derived from the visitor hash suffix. Pointer and label stay readable in screen pixels as the recorded page scales, and the label stays within the replay viewport. Cursor updates observe rrweb's recorded mouse position directly instead of polling at 10 Hz; transform-only interpolation runs while playing, with instant positions on pause/seek and under reduced motion. The optional trail remains off by default. Browser coverage checks pointer styling, readable size on resize, positioning, interpolation and reduced-motion behavior.

Reporter names also honor the Widget visitor-detail controls on both the form and server. When names are disabled, the form omits the field and the server discards even a forged submitted name. When enabled, the form explains that the name will be public. The regression runner passes 235 tests.

## Settings and reporter-name follow-up

At the user's request, new Lens posts now copy the submitted reporter name into the feedback author field when Widget name collection is enabled. Existing Lens expiry and deletion handling still clears that copy alongside the report metadata. All Lens controls now live under **Settings → Widget**: capture, screenshots, console errors, failed requests, replay, replay preselection, masks and both retention periods. The separate Lens navigation entry is removed; its old URL redirects to Widget settings. Admin permissions, the deployment feature flag and host embed opt-in are unchanged. The settings explain the required `data-lens="on"` attribute.

The Widget settings browser fixture exercises enable, save, reload, narrow layouts and member/feature gating using real components with mocked server actions. The node regression runner passes 234 tests, including reporter-name submission and the existing deletion/expiry privacy checks.

Implemented on `feat/lens-replay-foundation`, after commit 31942b7. Phase 3 and Phase 4 changes remain uncommitted, unpushed and undeployed. No new migration SQL was generated or applied; the approved `0054_lens_replay_foundation.sql` schema is reused unchanged.

## Result and decision

The private replay is now readable only through a member-gated, same-origin proxy that logs who read which replay without logging content. Screenshots, pending and linked replays are cleaned up on report expiry, report deletion and workspace deletion by queuing their object keys before any metadata cascade. The dashboard renders a scaled, masked replay that fits the recorded viewport with a named cursor, environment badges and similar reports.

Before `APPROVED PHASE 4`, accept that: (1) screenshots follow the existing Phase 2 attachment route and are **not** described as private; only the replay proxy is member-only, and (2) a real route → Neon pending replay → linked report → R2 read has not been run end to end; proof uses real components against a mocked boundary fixture. Log durability is bounded by Netlify function log retention, not a database audit trail.

## Files changed

- `src/app/api/lens/replay/[id]/route.ts` (new): GET only, no write method. Validates `workspace` and `id` as UUIDs, `requireFeature('lens')`, `requireAppUser`, `requireWorkspaceRole(... 'member')`, a 60/minute DB rate limit, then `findReadableLensReplay` before any storage read. Returns the bounded gzip bytes with `Content-Type: application/gzip`, `Content-Disposition: attachment`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, sandbox CSP. One structured `console.info` records workspace, replay id, user id and access time only — no bytes, contents, names or URLs.
- `src/server/lens/replay-read.ts` (new): `findReadableLensReplay` inner-joins replay → report → feedback → settings, all qualified by workspace. Requires replay `linked`, replay and report unexpired, feedback not soft‑deleted and not merged, and workspace `enabled` + `replayEnabled`. Returns the row only when its key matches `lens/<workspace>/<id>.json.gz`.
- `src/server/lens/deletion.ts` (new): `deleteFeedbackLensData` locks the report rows, selects linked pending/replay object keys and screenshot keys, inserts durable `workspace_file_cleanup` jobs, deletes the screenshot attachments, clears the typed `guestName`/`guestEmail` copies on the feedback row, then deletes the Lens report rows (cascading replays) last.
- `src/server/storage.ts`: adds `getReplay` using the existing R2 client with a 15-second abort, rejecting objects larger than 2,000,000 bytes and streaming with a hard cap.
- `src/server/actions/feedback.ts`: soft-delete now calls `deleteFeedbackLensData` inside the feedback-first lock order and wakes cleanup when keys were queued.
- `src/server/actions/workspaces.ts`: collects pending and linked replay keys and report screenshot keys into `workspace_file_cleanup` jobs from the locked transaction (payload stays `{storageKey}` with no `workspaceId`) before the workspace cascade.
- `src/server/attachment-cleanup.ts`: `cleanExpiredLensReports` erases typed name/email copies even when the storage delete fails (durable key retained); runs before the R2-configured guard so Lens identity data is always cleared.
- `src/server/actions/lens.ts`: `loadLensReportAction` now returns `screenshotId`, `elementBox`, `userAgent`→`browser`, masked `cursor`, and a safe `replay: {id, durationMs}` only after feature/settings/role/expiry/deleted/merged checks; screenshot attachment must be `attached`. New `loadSimilarLensReportsAction` returns up to 10 same-fingerprint reports in the same workspace, unexpired, not deleted/merged. Report creation no longer copies the typed name into `feedback.guestName`; the reporter label lives in expiring Lens metadata.
- `src/lib/lens-cursor.ts` (new): fixed eight-colour palette, `lensBrowser` UA mapping, masked email (`j***@e***`) and `lensCursorIdentity`, which keeps a raw email from ever appearing in the label and derives a stable colour from the four‑hex visitor suffix.
- `src/components/feedback/lens-player.tsx` (new): lazy `@rrweb/replay@2.2.2` player loaded only after an explicit "Load private replay" click. Same-origin cookie fetch, streamed compressed cap, `DecompressionStream('gzip')`, raw cap, `scrubReplay` re-pass before constructing `Replayer`. Asserts the iframe sandbox is exactly `allow-same-origin`; no `allow-scripts`, no raw HTML injection, no canvas. Scales to the recorded viewport via `ResizeObserver`, named cursor + clamped label anchored to `.replayer-mouse`, Play/Pause, Ent `Select` speed, Ent `Slider` scrub, Ent `Switch` trail that defaults off and is forced off under reduced motion, and a friendly “Report · Xs” marker from the frozen `ent:report` event. Timeline/cursor poll at 100 ms only while playing; DOM refs avoid a per‑frame React render.
- `src/components/feedback/lens-context.tsx`: content remounts on `workspaceId+feedbackId` so stale tenant state clears; environment shown as Ent `Badge`s (browser/viewport/release); screenshot via `next/image` `unoptimized` with a percentage selected‑element outline clamped to finite 0–100%; clickable similar reports via `onOpenRequest`; “Copy for agent” serialises context only, excluding replay and identity.
- `src/components/feedback/lens-settings.tsx`: replay enable, include‑by‑default and replay‑retention controls using Ent `Switch`/`Input`.
- `src/components/feedback/dashboard-request-detail.tsx`: passes `onOpenRequest` into `LensContext`.
- `tests/lens-phase4.test.ts` (new): cursor identity/label/colour stability without email exposure; replay lookup denies pending/expired/deleted/merged/disabled and foreign key; proxy authenticates and authorizes before storage, returns no‑store/nosniff/sandbox with no `Content-Encoding`, logs no contents/keys; report deletion queues keys before cascading and clears only Lens identity copies; expired names erased on storage failure; durable cleanup retains the key on failure and removes it only after success.
- `tests/lens/phase4-browser.mjs` (new): real components against mocked provider/actions/storage — single private read only after explicit load, `sandbox="allow-same-origin"`, zero scripts, Play/Pause/speed/seek/marker, cursor label inside the frame, responsive shrink, trail leaves no tail under reduced motion, and Copy‑for‑agent excludes replay/identity.

## Privacy and fidelity

The replay proxy is member-only and same-origin; it returns bounded gzip and logs identifiers only. Screenshots use the existing Phase 2 attachment route and are not described as private. Replay content never reaches a model/MCP path, and the Copy‑for‑agent payload excludes replay bytes and reporter identity. Report/workspace deletion and expiry queue object keys before cascading metadata, so a failed storage delete keeps the key until a later run confirms it. Lens name/email copies are cleared at report expiry and at report deletion.

## Verification

- `npx tsc --noEmit`: clean.
- ESLint over the touched components, server, lib and new tests: 0 errors (one pre-existing `widget-changelog.tsx` `<img>` warning, unrelated).
- Full node runner: **222 passed, 0 failed, 0 skipped**.
- `npm run build:lens`: host, lazy screenshot and disabled replay bundles written.
- `tests/lens/phase4-browser.mjs`: pass — `privateReads:1, screenshotOutline:true, controls:true, seek:true, reducedMotion:true`; screenshot evidence at `~/.capy/work/lens-phase4/dashboard.png`.
- Not verified: production bucket anonymity policy, and a live route → Neon → R2 read; both should be established before enabling replay for customers.

## Live verification and review fixes

Added after the first Phase 4 report, with explicit approval to run against a real backend.

The local PostgreSQL 14 instance now has pgvector 0.8.7 built from source against the Homebrew server, the `vector` extension created in `ent_pulse_preview_20261202`, and every pending migration applied (55 of 55 recorded, `lens_replays` and `pulse_embeddings` present). Neon was not touched.

`spikes/lens-replay/live-integration.ts` is the harness. It refuses any database that is not loopback, writes synthetic rows and objects, and removes them in a `finally`. Against real PostgreSQL and the real R2 bucket it passed 30 checks: the upload sanitizer, gzip magic and bounds, padded duration inside the 40-second window, pending-unreadable, link, the member read query, byte-identical R2 round trip, re-scrub on read, the raw cap, a real WebP screenshot round trip, expiry deleting exactly one report and its replay and screenshot rows plus both objects, deletion queuing the linked replay and screenshot keys without a `workspaceId` in the payload, an unlinked pending replay surviving report deletion until its 24-hour sweep, typed name/email copies cleared, and durable cleanup draining the queue with the objects confirmed absent.

Two defects surfaced during the live run and were fixed at the source rather than in the harness:

- `getReplay` consumed the R2 body with `transformToWebStream()`, which stalled until the 15-second abort; it now iterates the SDK body as an async iterable and still aborts past 2,000,000 bytes.
- The review flagged that a workspace setting alone offered Lens; `src/lib/lens-host.ts` now requires an embedded surface, an explicit `data-lens="on"` capability in the host's origin-checked visibility handshake, and an enabled workspace, and `public/widget.js` carries that capability in all three handshakes.

Still unverified: the bucket's Cloudflare public-access toggle. R2 does not implement bucket policies over the S3 API (501), the app has no `R2_PUBLIC_BASE_URL`, no `lens/` objects existed before this run, and unsigned S3 reads are refused. Confirming the toggle needs the Cloudflare dashboard or a scoped API token.
