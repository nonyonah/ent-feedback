# Ent product demonstrations

Preview the collection at `/widget-preview/demos`. This route is deliberately separate from the marketing page and excluded from search indexing. The showcase offers replay, pause/resume and a reduced-motion poster. Each scene lives in its own iframe so the Stageshow playback clock cannot affect the surrounding app.

## Embed a scene

```tsx
import {FeedbackVotingDemo} from '@/components/demos/feedback-voting';

export function FeatureSection() {
  return <div className="w-full max-w-[720px]"><FeedbackVotingDemo/></div>;
}
```

The application already provides Allo and its theme variables through the root layout. Do not introduce another font or scale the entire desktop scene down for phones: each component supplies a separate Stageshow compact composition. Demos pause/reset offscreen and when the document is hidden. Under `prefers-reduced-motion`, each shows the completed story without a cursor.

| Component | File | Source interaction / selected gold |
| --- | --- | --- |
| `FeedbackVotingDemo` | `feedback-voting.tsx` | `VoteButton`, `StatusLabel`, `compareFeedback`; Stageshow `reorder` and `table-edit` |
| `SubmitFeedbackDemo` | `submit-feedback.tsx` | public submission form and resulting request; `form-error` and `share` |
| `ProductRoadmapDemo` | `product-roadmap.tsx` | admin drag/drop, shipped-note confirmation; `reorder` and `freeform-drag` |
| `CustomerConversationsDemo` | `customer-conversations.tsx` | human inbox/reply composer, not AI; `messages` |
| `EmbeddedWidgetDemo` | `embedded-widget.tsx` | `widget.js`, widget navigation, voting; `phone-touch` and `share` |
| `SlackIntegrationDemo` | `slack-integration.tsx` | configured Slack feedback notifications; `overlap` and Slack study |
| `ManageFeedbackDemo` | `manage-feedback.tsx` | request detail and status selector; `table-edit` and `share` |

## Visual foundation

`foundation.tsx` maps Stageshow tokens to existing Ent variables: Allo via `--font-sans`, `--background`, `--card`, `--foreground`, `--muted-foreground`, `--border`, `--control-quiet` and `--primary`. Buttons, Hugeicons and status labels are imported from the app. `demos.css` scopes illustration geometry to `.ent-demo`; it does not change production components.

The MIT-licensed subset of Benji Taylor's Stageshow kit is in `kit/` with its license and notice. Only the host-reset exclusion for Ent's `data-slot` components is adapted: otherwise the kit's unlayered browser reset would erase Tailwind's actual button styles. The playback driver is from the skill's playground. No new runtime package is required.

## Data and claims

All names, messages, counts and requests are local deterministic examples. No scene imports product data providers, actions or API clients. CSV export is shown as a feature request, never as an available capability. The conversation reply explicitly says it is not available yet. No disabled AI functionality is included. The roadmap includes the real confirmation step after a card is dropped into Shipped.

Voting and status changes undo visibly before repeating. Widget state resets only after the panel closes. Forms and conversations hide their transient content before resetting. Longer message text naturally gives the conversations scene a different rhythm from the voting and widget scenes.

## Rehearsal and exports

The supplied Stageshow `film.mjs`, `layout.mjs` and motion checks can target a direct scene without the showcase controls:

```sh
node /path/to/stageshow/scripts/film.mjs \
  'http://localhost:3000/widget-preview/demos?scene=voting&capture=1' \
  --gate --states --report voting.json --out voting-contact-sheet.png
```

Scene ids: `voting`, `submit`, `roadmap`, `conversations`, `widget`, `slack`, `manage`. Repeat at `--width 390` and with `--reduced`. `capture=1` leaves timing to the verification/recording tool instead of the review player's clock. Contact sheets and video exports are delivered separately rather than bundled into the application.

Do not promote a scene into the landing page until its rehearsal report and visual review are accepted. A compilation pass is not visual approval.

### MP4 export

Run the showcase, install Playwright and ffmpeg on the recording machine, and export from the repository root:

```sh
PLAYWRIGHT_MODULE=/absolute/path/to/playwright \
FFMPEG_PATH=/absolute/path/to/ffmpeg \
node scripts/export-product-demos.mjs \
  'http://localhost:3000/widget-preview/demos' /absolute/path/to/exports
```

Set `CHROME_PATH` when using an existing Chromium executable, `DEMOS=voting,roadmap` to select scenes, or `DEMO_WIDTH=390` for phone compositions. The exporter records at 25 fps and 2× resolution with the kit's virtual clock, waits for the second opening mark, and rejects incomplete loops or browser errors. Each MP4 includes a JSON timeline and one PNG per second for review. Re-run exports after changing scene source.
