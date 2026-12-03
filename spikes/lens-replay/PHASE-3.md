# Lens Phase 3: replay capture and upload

Implemented on `feat/lens-replay-foundation`, after commit 31942b7. Phase 3 changes remain uncommitted, unpushed and undeployed. No new migration SQL was generated or applied; the approved Phase 1 schema is reused. Phase 4 is not implemented.

## Result and decision

The tested privacy canaries pass and the basic page retains a replayable 30-second window. The 1,000-card static dashboard does **not**: it hits the **4 MiB serialized-event buffer limit after 10,940 ms**, then reports replay unavailable. This is an observed buffer-limit stop, not an inferred recorder error. The current profile is intentionally conservative and is not a production-ready promise of replay on every page.

Before `APPROVED PHASE 3`, decide whether to accept the conservative guard/fidelity tradeoff or request tuning so the heavy dashboard can retain 30 seconds. Do not raise the limit blindly: raw JSON size is not JavaScript heap size, and rrweb full snapshots contribute substantial repeated data.

## Files changed

- `src/lens/replay.ts`: pinned recorder, startup after widget idle, all text/input masking, blocked media/forms/iframes/custom masks, no canvas or cross-origin frame capture. Computed layout styles are allowlisted. Full snapshots every five seconds plus `checkoutEveryNth: 100`; a fixed Report marker freezes the report-time window. Three internal errors disable recording and restore rrweb's instrumentation.
- `src/lens/replay-buffer.ts`: snapshot-aware retention, four-MiB serialized-event budget, 20,000-event cap and 500-mutations/second guard. Recording clears on overflow and sends an explicit unavailable reason. An initial 10,000-node preflight and an observer registered before rrweb guard large DOMs and mutation storms.
- `src/lens/replay-privacy.ts`: shared structural allowlist for snapshots and mutations. Masks text, drops input values, identifiers, data attributes, arbitrary attributes, plugins and stylesheet text. Removes URL channels, using `about:blank` metadata. Retains bounded numeric interactions and safe layout CSS only. Validates chronology, snapshot presence, 40-second maximum padded window, nesting/size limits and pointer time offsets. Metadata is anchored to the first retained full snapshot.
- `src/lens/replay-client.ts`: origin/source/request-ID checked handoff; iframe-only CompressionStream gzip; client raw/compressed caps. If gzip support is absent, replay fails closed and screenshot/report submission remains available.
- `public/widget.js`, `src/lens/protocol.ts`: load recorder only with replay-enabled config, defer both script loading and recorder start through idle callbacks, freeze events when Report is pressed, and release the frozen events only in response to the iframe's submission-time request. A pause clears the frozen replay and informs the iframe.
- `src/components/feedback/lens-report.tsx`, `src/server/actions/lens.ts`: checkbox text exactly describes the last 30 seconds with hidden text; checked by default only from the workspace setting; disabled when unavailable. Checking alone does not upload. Submit compresses/uploads only when checked. Pending replay IDs are cached across report retries and linked by the existing report action.
- `src/server/lens/replay-upload.ts`: bounded gunzip, JSON validation, server-side re-scrubbing, gzip re-encoding and measured metadata. Input gzip headers, extra fields and unsupported recorder/profile combinations are not persisted.
- `src/app/api/lens/replay/route.ts`: same-origin multipart POST, feature/workspace/replay gates, board/actor checks, DB-backed six-per-minute actor rate limit, bounded body and gzip MIME/size validation. Reserve a pending row before R2 writing so a failed/ambiguous storage write retains a cleanup key; failed uploads are expired for cleanup. No read handler or signed URLs.
- `src/server/storage.ts`: gzip object writer using the existing R2 client and `private, no-store` cache control.
- `package.json`, `package-lock.json`: exact `@rrweb/record@2.2.2`, published November 9, 2026 (at least 14 days old). rrweb internal packages are overridden to 2.2.2 so their ranges cannot select December's newer release. No other direct dependency added. The application player dependency waits for Phase 4.
- Built `public/lens-replay.js` and `public/lens.js` updated. Recorder plus privacy/buffer logic is **84,963 raw bytes / 26,963 gzip bytes**, below the 40 KB recorder target.
- Tests: `tests/lens-replay-{privacy,route,recorder}.test.ts`, `tests/lens/phase3-browser.mjs`; the old Phase 2 placeholder assertion now verifies the separately gated recorder and its bundle budget instead. Workspace-off browser coverage is retained.

## Privacy and fidelity

The profile is `lens-masked-v1`, recorder version `2.2.2`. Full snapshots, added nodes, text mutations, attribute mutations and input events are re-scrubbed before buffering, before compression, and again before persistence. Password, email text, URL query/fragment, data attribute and dynamically mutated canaries were absent from decompressed upload bytes.

No request/response bodies, canvas pixels, images, video or iframe content are recorded. Replay content has no model/MCP path. Names/email remain separate report metadata, not replay content.

This profile drops arbitrary CSS, custom attributes and fonts to avoid channels that masking alone does not cover. Layout is approximate rather than pixel-perfect, and stylesheet-driven animations are not preserved faithfully. Safety limits can disable replay on large/busy pages while leaving the bug report usable. This tradeoff needs explicit acceptance before moving on.

## Verification

- Full existing node runner: **216 passed, 0 failed, 0 skipped**.
- ESLint, TypeScript and `git diff --check`: pass.
- Existing Phase 2 Chrome flow: passes, including workspace-off behavior, screenshot masking, removal and graceful screenshot failure; replay is not requested with replay config off.
- Phase 3 Chrome flow: checked and unchecked submissions, no upload before submission, URL/text/data canaries, mutation-storm pause and retained-window playback pass.
- Latest small-page recording: **49,169 raw bytes; 1,393 compressed bytes; 18 events; 31,908 ms** including the full snapshot preceding the visible 30-second cutoff.
- Pinned replayer reconstructed the sanitized recording in an iframe with sandbox `allow-same-origin`, zero script elements and no executable scripts.
- Heavy 1,000-card fixture: replay unavailable at 35 seconds; observed `buffer-limit` pause after **10,940 ms**.
- Actual configured R2 adapter: a temporary synthetic object was written successfully and deleted. No production feedback or replay rows were seeded by this probe.

Endpoint/database boundaries in automated upload tests are mocked. A complete production route → Neon pending row → report-link transaction → R2 integration run was not performed. R2 anonymous access policy was not independently audited; no public base URL was configured for the anonymous HEAD probe. The Phase 4 authenticated read route, access logging, player UI and deletion-on-user-delete flow are not built yet. Keep production replay disabled until those protections are complete.

The existing expiry maintenance path handles expired pending uploads and replay retention; tests verify workspace-scoped deletion and preservation of keys when storage deletion fails. No scheduler, Netlify, Cloudflare or Pulse code changed.

Browser fixture evidence: `~/.capy/work/lens-phase3/form.png` and `events.json` (synthetic and scrubbed). Reproduce with `node --import tsx --test tests/lens/phase3-browser.mjs` using the already-installed Playwright harness specified in the file; no browser-testing dependency was added to the app.

Stop here for Phase 3 review. Do not begin Phase 4 before approval.
