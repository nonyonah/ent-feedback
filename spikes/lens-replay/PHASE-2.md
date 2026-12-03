# Lens Phase 2

Branch: `feat/lens-replay-foundation`. No deployment, push, scheduler, Netlify, Cloudflare, Pulse, or Phase 3 work. No new migration SQL in this phase. The previously approved 0054 migration remains applied to Neon only.

## Files and shipped behavior

- `public/widget.js`: when `data-lens="on"` is present, request `/api/public/lens-config?project=...`; require a valid enabled config before loading Lens. Start the collector during enabled-widget bootstrap, not when the visitor finally clicks Report. Respect screenshot/console/network flags and authoritative workspace masks. Preserve the existing message origin/source checks and `data-release` handoff. Replay is not loaded.
- `src/lens/collector.ts`: in-memory 20-error and 20-failure buffers; no bodies, query strings or fragments in failed requests; SPA navigation resets context; wrappers preserve native return/error behavior; three internal errors disable collection; teardown restores only wrappers still owned by Lens, leaving later host instrumentation alone.
- `src/lens/picker.ts`, `protocol.ts`, `index.ts`: Shadow DOM picker, masked-node exclusion, tag/selector/text/bounding box capture, click/touch selection and Escape cancellation. Escape stops propagation so reopening the iframe is not immediately undone by the launcher's Escape handler. Bounds and message payload caps remain validated.
- `src/lens/screenshot.ts`: lazy screenshot script, workspace and built-in masks applied to the cloned tree, no live host style mutation. Inputs are also hidden. Preserve masked-node layout using clone opacity; crop to the viewport so element coordinates match; scale to max 1600px, emit WebP under 2,000,000 bytes. CSP/capture failures return metadata without a screenshot.
- `scripts/build-lens.mjs`, generated `public/lens.js`, `public/lens-screenshot.js`, `public/lens-replay.js`: classic-script host, separately lazy-loaded screenshot code, and an inert replay placeholder. The extra screenshot bundle is necessary to avoid downloading/executing the screenshot library when collection first starts. The replay placeholder records nothing and is never requested.
- `src/lens/replay.ts`: disabled placeholder only; no rrweb dependency added to the application.
- `src/components/feedback/lens-report.tsx`: required description, manually typed optional name, optional email, technical-details checkbox, screenshot removal that retains report metadata, and sending/error states. A screenshot is included independently of technical details and can be removed explicitly. The form uses existing UI components/styles and no longer adds 120px of empty space above its title.
- `package.json`, `package-lock.json`: exact existing dependency pin `modern-screenshot: 4.7.0`, published April 16, 2026. No dependency graph change and no additional application dependency.
- `tests/lens-phase2.test.ts`, `tests/lens/phase2-browser.mjs`: host wrapper lifecycle, limits, navigation, native failures, disabled collection, inert replay bundle, and real-browser capture/form tests.
- `examples/lens-test/index.html`: manual fixture with console error and failing fetch. Edit its loader's project key and origin for a local test workspace, then serve it with `python3 -m http.server 3334 --directory examples/lens-test`. Do not submit synthetic reports to a production workspace.

## Browser evidence

The browser harness renders the actual LensReport and UI components with existing compiled CSS, while mocking the workspace provider and server actions. It serves the actual widget and built Lens bundles. It does not write feedback to a database or upload to R2.

Chrome verified:

- Workspace-off config loads no collector.
- Wrong-origin/wrong-source capture messages are ignored; wrong-source start cannot open the picker.
- Escape returns to the form; clicking the target then captures it.
- Screenshot code is absent until the first capture.
- At a 1800px viewport, output is **1600×844 WebP, 4,984 bytes** in the measured run.
- A red masked section produces zero red pixels in the screenshot; the live host section retains its original opacity. Password input is visually hidden in the captured image.
- Capture carries the console error, query-free failed request and release label.
- Removing the screenshot leaves the report submit-capable and omits imageData.
- Aborting the screenshot script still permits a metadata-only report.
- The replay script is never requested.

Evidence is stored at `~/.capy/work/lens-phase2/form.png`, `capture.png`, and `captured.webp`. This is fixture evidence, not a claimed real DB/R2 round-trip.

## Bundle sizes

| Bundle | Raw bytes | Gzip bytes |
| --- | ---: | ---: |
| Host | 7,332 | 3,167 |
| Lazy screenshot | 28,741 | 11,210 |
| Disabled replay placeholder | 34 | 54 |

## Approval boundary

Verification: **205 node tests passed, 0 failed, 0 skipped**, plus the Chrome browser test passed. ESLint, TypeScript and `git diff --check` passed. Source and generated bundles are committed locally; nothing was pushed.

No new SQL, no new dependency decision, and no recorder enabled. The Phase 0 privacy scrubber remains a blocker for Phase 3. Stop for `APPROVED PHASE 2`; do not begin replay capture/upload until then.
