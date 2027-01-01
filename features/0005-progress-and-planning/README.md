# Progress and planning (client)

**Status:** Done (2027-01-01, confirmed by the owner after 0.3.3; agreed 2026-12-30) · discussed together with host 0006 Feature overview and planning; the shared decisions are kept there · **Project:** client (`client/`)
**Related:** host 0006 Feature overview and planning
**Product feature:** [0003 Progress and planning](../../../features/0003-progress-and-planning/README.md)

## Goal
The app's Progress and Planning sections, and the Owner's open questions grouped by feature.

## Carried over from product 0003
- **Progress** (sidebar, everyone; decisions 2-4, 12): tabs In progress / Not started yet / Complete; product features with their project features inside, each with a bar (milestones done / total) and unanswered / total questions; expanded, the description and the checklist; feature groups as a label; "updated … ago".
- **Planning** (sidebar; decisions 5-9, 12): the feature order with drag to reorder (owner), read-only for developers; topics with the lead (order, future, one per feature) with full-text replies; proposal cards (before → after, Apply / Reject); highlights after changes; the plan history with before/after diffs; a Refresh button (decision 11).
- **Owner → Open questions** (decision 10): a collapsible box per feature (plan order, "General" last) with the name and unanswered / total; boxes with unanswered questions start open; unanswered questions as today (who, how long, hand on); answered folded under "Answered (n)" with who and the answer.

## Decisions
| # | Decision | Why |
|---|---|---|
| 1 | **Planning: the plan order on the left, the open thread on the right.** The order stays visible (the owner drags to reorder; plan items without a folder marked "plan"); threads are tabs above the conversation (Feature order, Future, one per feature opened, History); clicking a feature opens its thread; proposal cards sit in the conversation with Apply / Reject…; the message box at the bottom. Dropped: a thread list with one thread full width (the order would be hidden while discussing it) | Recommended and chosen (2026-12-30) |
| 2 | **Progress: a row per product feature with its bar and counts, expanding in place:** name, group label, bar (milestones done / total), questions unanswered / total; expanded, the description, the checklist and its project features as smaller rows, each expandable the same way. Dropped: cards in a grid with a detail page | Recommended and chosen (2026-12-30) |
| 3 | **The lead's replies and the feature descriptions are rendered as markdown** (headings, lists, tables, code), safely: no HTML, links open in the browser. Dropped: plain text | Recommended and chosen (2026-12-30) |
| 4 | **Diffs are unified, per file, folded, removed/added lines in red/green,** long unchanged parts hidden. Dropped: side by side (needs a wide window) | Recommended and chosen (2026-12-30) |
| 5 | **New replies: a badge on Planning and on the topic's tab, plus the taskbar flash** and the orange tray icon when the window is hidden; the badge counts unread replies and open proposals. No banner (banners are for what blocks work). Dropped: badge only; a banner | Recommended and chosen (2026-12-30) |
| 6 | **The first overview is built by itself:** Progress shows "The lead is building the overview…" until the first features arrive, then fills in as they come (host 0006 decision 13). Dropped: building only when the owner presses Refresh | Recommended and chosen (2026-12-30) |
| 7 | **"Topics", not "threads", in the app:** the owner starts one with a subject, or opens a feature's topic from its row; topics the lead added show who started them and why (host 0006 decision 14) | The owner (2026-12-30): "thread" wasn't clear; they're topics, started by the owner directly or added by the lead |
| 8 | **Planning shows one thing at a time on the right; the list on the left stays short.** Left: the general topics (Feature order, Future, the owner's and the lead's), History and + New topic, then the plan order by name only (a "plan" tag for items without a folder, unread badges); features of one group sit under the group's name with a bar on their side. Right: the selected item only: for a feature, a header with its name, group, key, status, questions, progress bar, a short description and the ↑/↓ buttons, then its topic; developers see the same header without the topic. Replaces decision 1's topic tabs (several features ended up open side by side as tabs) | The owner after trying 0.3.0 (2026-12-30): "only one should open at once in the right side", a small description on top and then the discussion, group members marked with the group's name, "do not put a lot of info in the list itself, move the details to the right" |
| 9 | **Planning fills the window and never scrolls as a page.** Left: two separate cards, Topics (as tall as it needs, up to about half) and Plan order (its list scrolls by itself). Right: the title or feature header stays on top, the discussion scrolls by itself (to the newest message when one arrives), the message box is always at the bottom. **Dragging is visible:** each feature has a ⠿ grip and a grab cursor, the dragged feature is dimmed with a dashed outline, and a line with a dot shows the gap it will land in (none where it wouldn't move) | The owner after trying 0.3.1 (2026-12-30): "the right side has to scroll separate from the list and the entire page… the text input has to stay always in the screen… so the page never jumps up and down"; separate the Topics and Plan order cards; make it clear the plan features are draggable, with indicators of where they'll end up |
| 10 | **Each plan entry is its own small container** (border, rounded) holding the grip, the group's name in small accent capitals above the feature's name when it has a group, the "plan" tag and the unread badge. Containers sit with a gap between them; the drop line falls in that gap, and a container moves as a whole. Replaces decision 8's group label rows and side bar | The owner after trying 0.3.2 (2026-12-30): the group label rows "break the order indicators and ordering"; put each feature in a container with the group name inside, so containers move around |

## Open questions
None.

## Database
None (the app keeps no data of its own for this).

## Built (2026-12-30, version 0.3.0)
- **Session** (`src/core/session.ts`): the overview (fetched on sign-in, refreshed per `overview.changed`, changed features highlighted for 8 s), planning state for the owner (topics, the open topic, unread count, whether the lead is working), and the actions: open/start/send topic, apply/reject proposal, reorder (shown at once, rolled back if the host refuses), refresh. Unread lead replies make the taskbar flash and count in the tray.
- **0.3.1** (decision 8): `Planning.tsx` reworked into the short list (topics, History, plan order grouped by group) and one selected item on the right (`FeatureHeader` above the topic).
- **0.3.2** (decision 9): the Planning section fills the window (`.content.fill`), separate scroll areas, drag indicators; tests for the drag (screen) and for the scrolling and a real mouse drag (e2e).
- **0.3.3** (decision 10): plan entries as containers with the group name inside; no label rows between them.
- **Screens:** `Progress.tsx` (the three tabs, rows with bar and counts, expanding to the description, checklist and project features; "Discuss in Planning" and Refresh for the owner; "The lead is building the overview…" while empty), `Planning.tsx` (the order on the left with drag and ↑/↓ buttons, read-only for developers; topic tabs, "+ New topic", the conversation with proposal cards and Apply / Reject…, the History tab with diffs), `Owner.tsx` (open questions in a box per feature: unanswered / total, open when something is unanswered, answered folded), `Markdown.tsx` (a small safe markdown renderer: headings, lists, tables, code, bold/italic, https links), `Diff.tsx` (unified diffs per file, folded).
- **Note:** a `useEffect` must not return `element.scrollIntoView(...)`: newer Chromium returns a Promise there, which React calls as a cleanup ("x is not a function"). The effects use braces.
- **Tests:** 6 new screen tests (Progress ×2, Planning ×3, Owner boxes; 45 pass); the owner e2e test now goes through Progress, a highlight, a planning message, a reply and a proposal from the lead, Apply, a reorder and the questions by feature, against the real host's `Planning`. Both e2e tests pass, in development and with the packaged app.

## Commits
| Commit | Date | Release | What |
|---|---|---|---|
| [0efe847](https://github.com/PuyaYavari/huddle_client/commit/0efe84761e194b5eb7def889710676d152e1f0b2) | 2026-12-30 | 0.3.3 | Plan entries as containers with the group name inside |
| [3c4f7b1](https://github.com/PuyaYavari/huddle_client/commit/3c4f7b1f8bfc1dbcb0b082995bdb4d823d536730) | 2026-12-30 | 0.3.2 | Planning: separate scroll areas, message box always visible, two cards, drag indicators |
| [ae6b175](https://github.com/PuyaYavari/huddle_client/commit/ae6b1750b28124c9f9d5cd11ef8d9684af715ec4) | 2026-12-30 | 0.3.1 | Planning: one item at a time on the right, short list grouped by feature group |
| [09aa23d](https://github.com/PuyaYavari/huddle_client/commit/09aa23d930cd6fdb593c604745a9a294c2ae0c2d) | 2026-12-30 | 0.3.0 | Progress, Planning, open questions by feature |
