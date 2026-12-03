# Lens replay Phase 0

Decision: **NO-GO for production replay with only rrweb masking options.** Bundle and fixture compression budgets pass; URL tokens and data attributes leak. Phase 0 changed no application code, root dependencies, migrations, scheduler, deployment configuration, or databases. The spike began on `spike/lens-replay` and is retained with the approved follow-up work on `feat/lens-replay-foundation`.

## Versions and reproduction

`@rrweb/record` and `@rrweb/replay` are exactly **2.2.2**, published November 9, 2026 (24 days before this measurement). Internal rrweb packages are overridden to 2.2.2 to avoid their ranges resolving to December 1's 2.3.1. The entry-point artifacts are self-contained bundles; overriding internals did not change the measured output sizes. No modern-screenshot dependency is needed for this replay-only spike; the existing application dependency is unchanged.

Measured December 3, 2026 on this Mac, Chrome **159.0.8154.34** headless, Node **24.13.0**, viewport 1280×800. Five pages ran concurrently. Each received 30 scheduled seconds of mouse movement and alternating scroll, and the form received email edits. The dashboard has 1,000 cards and 20 text updates/second. The media page blocks canvas and a different-origin iframe (`localhost` vs `127.0.0.1`). The animation is a constant CSS transform animation, not an unrepresentative JavaScript mutation loop.

```
cd spikes/lens-replay
npm ci --ignore-scripts
npm run build
PLAYWRIGHT_PATH="$HOME/.capy/work/analytics-probe/node_modules/playwright" npm run measure
npm test
```

The harness uses the already-installed Playwright outside the repository; it is not a new dependency. Chrome must be installed. The temporary fixture server binds port 18765 and closes when measurement exits. `dist/`, raw synthetic recordings and logs are ignored; `bundle-sizes.json` and `results.json` retain measurements. Run measure before tests: browser-evidence tests are skipped when the corresponding evidence file is absent.

## Bundles

Browser IIFE, esbuild minified, ES2020, gzip level 9:

| Bundle | Raw bytes | Gzip bytes |
| --- | ---: | ---: |
| Recorder | 75,487 | **23,458** |
| Replayer | 276,296 | **86,291** |

Recorder is below both decimal 40 KB and binary 40 KiB. These are JavaScript-only transfer sizes; player CSS is separate. No application widget payload was changed.

## Recordings

| Page | Raw event bytes | Gzip bytes | Retained heap delta, bytes | Events | Events/s |
| --- | ---: | ---: | ---: | ---: | ---: |
| Plain HTML | 8,257 | 931 | 741,824 | 63 | 2.10 |
| Dashboard | 959,016 | 48,651 | 5,743,608 | 93 | 3.10 |
| Password/email form | 5,307 | 859 | 1,534,220 | 35 | 1.17 |
| Canvas/cross-origin iframe | 4,475 | 695 | 706,852 | 32 | 1.07 |
| Constant CSS animation | 4,617 | 781 | 976,924 | 32 | 1.07 |

Heap is CDP `Runtime.getHeapUsage.usedSize` after forced GC minus a baseline after loading rrweb but before recording. It includes recorder/runtime allocations and page changes, **not exclusively event objects**, and is not whole-process RSS or a peak measurement. Negative/variable deltas would be possible. Duration is 30 seconds scheduled, with timing overhead: measured wall-clock totals are 30.095–32.518 seconds; events/s uses the scheduled 30 seconds. Synthetic fixtures establish feasibility, not a guarantee for arbitrary customer pages.

All five recordings are below 500,000 compressed bytes, and below 2,000,000. A real hard cap still needs enforcement on buffer admission and upload; these measurements do not prove all pages fit it.

## Snapshot ring

`checkoutEveryNth: 50` counts incremental **events**, not DOM nodes or seconds. The source resets the counter at full snapshots. A valid window keeps the full snapshot immediately before `now - 30 seconds`, its latest preceding metadata event, and every subsequent incremental event. Arbitrarily trimming the oldest event breaks replay references.

A 65-second, 10-Hz mutation test produced 678 events and 14 full snapshots. Retaining the final window kept 314 events, 30,001 ms from its base snapshot, gzip 3,602 bytes. The retained events started with metadata (4), full snapshot (2), then incremental (3); the player reconstructed the paragraph after rendering settled. Node tests verify snapshot selection and missing-snapshot rejection.

Count-only checkout cannot bound time on quiet pages, and full snapshots can be large. Production needs a time-based checkout policy (or explicit timed `record.takeFullSnapshot`) plus byte limits; keep a snapshot preceding the cutoff rather than promising exactly 30,000 ms at all times. That policy was not implemented in app code in this spike.

## Privacy: blocker

Options: `maskAllInputs: true`, `maskTextSelector: '*'`, media blocked, no canvas or cross-origin iframe recording.

Observed absent from serialized events: password canary, initial email input, typed email, email in ordinary text. Observed **present**: top-level URL query token and fragment in metadata, anchor query token and fragment, and `data-secret` value. Gzip does not sanitize them: decompressing preserves the canaries. The generic `URL_CANARY_987` scan is also a substring of `PAGE_URL_CANARY_987`, so its occurrence on non-form fixtures is the top-level URL canary, not an extra anchor leak.

These options mask text/input values, not arbitrary attribute values or URL-bearing metadata. No claim is made about every other CSS, attribute, shadow-DOM or custom-plugin leak. Production requires an allowlist-based serialized-event scrubber covering full snapshots AND incremental attribute mutations and metadata, followed by adversarial regression tests. Blocking only the initial DOM or stripping only the page URL is insufficient. Do not upload these baseline recordings.

## Mutation storm and pause boundary

10,000 DOM additions in 10.256 seconds produced 106 rrweb events, **4,081,562 raw bytes**, gzip **209,161 bytes**. MutationObserver batches many node changes into one event; events/s is not a mutation budget. Repeated full snapshots also serialize the growing tree. A low gzip result does not mean low CPU or memory cost, and random/high-entropy page attributes can compress much worse.

Proposed initial pause policy, NOT a measured safe performance threshold: stop and discard replay when serialized retained data exceeds 4 MiB, or more than 500 mutation records/nodes per second persists for two consecutive one-second windows. Count adds/removes/attributes/texts, not emitted events. Final compressed upload must still reject >2 MB. The observed storm is already approximately at the raw-byte boundary after ten seconds. Benchmark CPU/frame impact on representative customer pages before choosing final limits.

## Player isolation and named cursor

Actual default player iframe sandbox: **`allow-same-origin`**, without `allow-scripts`. A recording of a page with a script tag and inline onclick handler was replayed; both dashboard and replay globals stayed false after clicking the replayed button. Rebuilt script count was zero and onclick was absent. Never enable `UNSAFE_replayCanvas`: source inspection shows that option creates an iframe with `allow-scripts`.

A text label appended to `.replayer-mouse` remained attached after window scroll, resize event, speed change from 1× to 4×, pause/seek and restart. This establishes feasibility within a player instance; destruction/recreation requires reattaching. It does not implement production cursor colors, email masking or reduced-motion behavior.

## Compression support

Chrome runtime probe: `typeof CompressionStream === 'function'`. Published compatibility data supports gzip in Chrome 80+, Firefox 113+, Safari 16.4+ (including iOS). Firefox and Safari were not executed on this machine, so these are documentation-backed compatibility claims, not local measurements.

Sources: https://developer.mozilla.org/en-US/docs/Web/API/CompressionStream and https://caniuse.com/mdn-api_compressionstream_compressionstream_gzip .

Under the no-extra-dependency rule, fallback is **disable replay with a clear unavailable state and keep screenshot/report submission working**. Do not pretend plain JSON is gzip. A JavaScript gzip fallback would require approving another dependency or maintaining an encoder; neither was added.

## Tests and approval

`npm test`: **8 passed, 0 failed, 0 skipped** with generated recording evidence present. Passing privacy tests explicitly reproduce the leak; they do NOT mean replay is privacy-safe. Build and measurement harness completed successfully.

Files: package/lock, build and measurement harnesses, privacy/ring/bundle/player checks, five HTML fixtures, player shell, gitignore, bundle-size JSON, measurement JSON, this report. Migration SQL: **none**.

Stop here. Decision needed before `APPROVED PHASE 0`: accept fail-closed replay when CompressionStream is absent, and approve designing/testing the mandatory event scrubber in the next phase, or decline replay because the baseline fails the no-leaks requirement. Phase 1 has not started.
