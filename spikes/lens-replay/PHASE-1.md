# Lens Phase 1 foundation

Branch: `feat/lens-replay-foundation`, based on the existing Lens work from PR #45. No push, deploy, scheduler, Netlify, Cloudflare or Pulse change. After explicit Phase 1 approval, migration 0054 was applied to Neon on December 3, 2026. The approved foundation is included with the Phase 2 commit.

## Changes

- `src/server/db/schema.ts`: replay settings default off; 30-day replay retention; nullable reporter name and visitor hash suffix; `lens_replays` metadata with size/status/key checks, RLS, workspace-qualified report FK and uploader identity.
- `src/server/lens/reports.ts`: optional replay reference, single-screenshot validation, visitor label calculation, fingerprint normalization using route + first scrubbed console error + failed request path/status (not method).
- `src/server/lens/config.ts`: settings validation and an explicit public response allowlist. Optional replay settings preserve existing settings clients instead of resetting replay preferences.
- `src/server/lens/replays.ts`: transaction-scoped pending replay ownership/age/expiry checks and linking. The report and replay must share a workspace and the submitting actor must own the replay. Replay expiry is bounded by the report expiry.
- `src/server/actions/lens.ts`: report/name/label/replay linking in the feedback transaction; screenshots use sanitizeImage → putImage → linkAttachments; reject simultaneous inline and attachment screenshots; settings rechecked under a transaction lock; technical data omitted when consent is false. Read actions remain flag/workspace gated.
- `src/app/api/public/lens-config/route.ts`: public project-key config, DB-backed read and project rate limits, 15-second successful-response cache, CORS for embedding sites. Success AND error bodies have exactly `lens`, `screenshot`, `console`, `network`, `replay`, `mask_selectors`; errors fail closed and are not cached. The project handle identifies the workspace through its join to lens_settings; no names, IDs, retention, replay keys or credentials are exposed.
- `src/server/attachment-cleanup.ts`: delete replay objects before report deletion; expired linked replay cleanup and pending uploads older than 24 hours; failed object deletion retains the row/key for retry. Uses the existing maintenance entry point.
- `src/server/mcp/tools.ts`: Lens context requires both the global flag and workspace setting and ignores expired reports. Explicit field selection excludes replays and reporter identity.
- `tests/lens-foundation.test.ts`, `tests/lens-config-route.test.ts`, `tests/lens-replay-cleanup.test.ts`: caps/defaults/FK checks, hash/fingerprint behavior, workspace and actor isolation, ownership-query scope, expiry limits, strict public route shape/cache/rate calls, and failed-cleanup retry preservation. Existing Lens tests remain unchanged.

## Migration SQL

Migration: [0054_lens_replay_foundation.sql](../../drizzle/0054_lens_replay_foundation.sql), with `drizzle/meta/0054_snapshot.json` and `_journal.json` updated. Generated without application during Phase 1, then applied to Neon after the user's explicit approval. Verified 55 recorded migrations, replay table RLS, workspace-qualified cascading report FK, replay defaults false and retention default 30. The preview database was not migrated. No DB integration harness was run.

The migration adds one table, two nullable report columns, three settings columns, checks, compound report/workspace FK, uploader FKs and an expiry index. Existing reports/settings are preserved, replay remains false, and old reports' new identity fields stay null.

## Decisions to review before APPROVED PHASE 1

1. Pending replay `lens_report_id` is nullable until report submission. A status constraint requires null for pending and non-null for linked. This is necessary because Phase 3 uploads before the report exists. Two uploader identity columns support the existing actor/attachment ownership model.
2. Replay duration metadata permits up to 40 seconds, leaving room for a full snapshot preceding the 30-second cutoff. The intended visible window remains 30 seconds; capture limits and scrubbing arrive in Phase 3. Compressed size uses the stricter decimal 2,000,000-byte ceiling.
3. Retention cleanup continues after a workspace disables Lens: disabling collection must not prevent deletion of retained private data. Like existing cleanup, maintenance enumerates expiry candidates globally; all subsequent replay/report object-row operations include workspace scope. This is a maintenance-only exception to request-level tenant scoping, not a public cross-workspace query.
4. The new fingerprint omits HTTP method to match the supplied path/status definition. Previously stored fingerprints are not backfilled by this migration.

The privacy scrubber identified in Phase 0 is still mandatory before enabling uploads; no replay capture/upload/player implementation is introduced here. Settings UI and widget changes wait for their approved phases.

## Verification

Full node regression suite: **199 passed, 0 failed, 0 skipped**. Lint passes, TypeScript passes, and `git diff --check` is clean. Endpoint/storage boundaries in the new tests are mocked; no successful R2 operation or migrated-schema integration run is claimed.

Stop after this phase. No Phase 2 work until `APPROVED PHASE 1`.
