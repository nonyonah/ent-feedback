# Motion implementation plans

Implemented in order 001 → 002 → 003; 002 and 003 share the tokens introduced in 001.

| Plan | Severity | Status |
| --- | --- | --- |
| [001 unify-surface-motion](001-unify-surface-motion.md) | HIGH | DONE |
| [002 respect-input-and-motion-preferences](002-respect-input-and-motion-preferences.md) | MEDIUM | DONE |
| [003 keep-toast-feedback-interruptible](003-keep-toast-feedback-interruptible.md) | MEDIUM | DONE |

Verified with TypeScript, focused ESLint, browser keyboard/reduced-motion checks, and actual desktop/mobile component captures. Evidence and remaining limits: [UI audit](../docs/ui-audit/README.md).

## Infrastructure plans

| Plan | Severity | Status |
| --- | --- | --- |
| [004 move-job-timing-to-cloudflare](004-move-job-timing-to-cloudflare.md) | HIGH | Phases 1–3 local and verified; activation pending |
