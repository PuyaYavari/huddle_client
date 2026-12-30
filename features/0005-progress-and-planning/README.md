# Progress and planning (client)

**Status:** Discussing (started 2026-12-30) · discussed together with host 0006 Feature overview and planning; the shared decisions are kept there · **Project:** client (`client/`)
**Related:** host 0006 Feature overview and planning
**Product feature:** [0003 Progress and planning](../../../features/0003-progress-and-planning/README.md)

## Goal
The app's Progress and Planning sections, and the Owner's open questions grouped by feature.

## Carried over from product 0003
- **Progress** (sidebar, everyone; decisions 2-4, 12): tabs In progress / Not started yet / Complete; product features with their project features inside, each with a bar (milestones done / total) and unanswered / total questions; expanded, the description and the checklist; feature groups as a label; "updated … ago".
- **Planning** (sidebar; decisions 5-9, 12): the feature order with drag to reorder (owner), read-only for developers; threads with the lead (order, future, one per feature) with full-text replies; proposal cards (before → after, Apply / Reject); highlights after changes; the plan history with before/after diffs; a Refresh button (decision 11).
- **Owner → Open questions** (decision 10): a collapsible box per feature (plan order, "General" last) with the name and unanswered / total; boxes with unanswered questions start open; unanswered questions as today (who, how long, hand on); answered folded under "Answered (n)" with who and the answer.

## Decisions
| # | Decision | Why |
|---|---|---|

## Open questions
- Layout of Progress and Planning; how replies are rendered (markdown); the diff view.

## Database
None (the app keeps no data of its own for this).

## Commits
| Commit | Date | Release | What |
|---|---|---|---|
