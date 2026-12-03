# Changelog entries · 2026-12-03

Publish-ready copy for Ent’s own changelog (dashboard → **Changelog** → **New entry**). The same three entries are already created in the local preview workspace `pulse-playground`, where they render on `/p/pulse-playground/changelog`.

## Visual bug reports with Lens

- Slug: `visual-bug-reports-with-lens`
- Category: New feature
- Summary: A camera action captures the page a visitor is reporting, with anything you masked hidden.

Lens adds a camera action to the feedback composer. A visitor picks the element that misbehaved, and Ent captures a screenshot with the selectors you masked hidden, the last 20 console errors and the failed requests without their query strings.

The capture travels with the report: it appears on the post, in the Linear issue body and in the Slack message, and the copied agent prompt starts at the route file that owns the element.

Open Settings → Widget to choose what a capture keeps, mask elements and set retention. Lens stays off until you enable it.

## Private replays, members only

- Slug: `private-replays-members-only`
- Category: Improvement
- Summary: The last 30 seconds of a session, text hidden, opened only by signed-in members.

A Lens report can carry a private replay of the last 30 seconds before the bug, with page text hidden as it plays. Visitors can turn it off before submitting, and you choose whether it is preselected.

Replays are never given a public link. Only members signed in to Ent can open one, and notifications only say a replay exists rather than where it is. Replay retention deletes it on the schedule you set, and capture retention can remove it sooner.

## Weekly AI summaries with Pulse

- Slug: `weekly-ai-summaries-with-pulse`
- Category: New feature
- Summary: Each week Ent reads the feedback you collected and writes what people asked for, with every sentence citing the posts behind it.

Pulse groups the week’s requests into themes and writes a label with a two-sentence explanation for each. Every sentence cites the posts it rests on, and a sentence that cannot cite one is rejected rather than published, so the summary does not invent a theme.

Digests appear in the dashboard and are delivered to Slack and email through the same queue as other notifications. Turning Pulse off stops generation and any digest still waiting to send.
