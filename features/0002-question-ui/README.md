# Question UI (client)

**Status:** Agreed (2026-12-30; started 2026-12-29) · discussed together with host 0002 Store and routing; the shared decisions are kept there · **Project:** client (`client/`)
**Related:** host 0002 Store and routing
**Product feature:** [0001 Core design](../../../features/0001-core-design/README.md)

## Goal
The terminal UI for batches.

## Requirements and design
Carried over from product feature 0001 (decision numbers refer to it):
- A Node terminal app (decision 10).
- A batch shows up to about 4 questions, each with options, the recommended one first, and Other, like AskUserQuestion (decisions 10, 23).
- Two buttons after answering: *Submit* and *Submit and get next batch*; after a plain Submit only *Get next question batch* (decision 21).
- Handed-on questions show their context (decision 16). Owner-only actions for the owner: invites, settling ties, handing on (decision 24).

## API
To be discussed.

## Decisions
| # | Decision | Why |
|---|---|---|
| 1 | **Tabs: one question at a time, then a review page,** like AskUserQuestion: arrow keys between questions, options with the recommended one pre-selected, Other (multi-line), skip with a reason, pass, "question about this"; the review page lists all answers with **Submit** and **Submit and get next batch**. Dropped: all questions on one scrolling page | Recommended and chosen by the user (2026-12-30) |
| 2 | **The idle screen shows** how many questions are waiting for you (e.g. "3 questions waiting (2 topics)", live, next to **Get next question batch**), the host status (running / paused / offline) and who's online. Dropped: desktop notifications | Recommended and chosen by the user (2026-12-30) |
| 3 | **Ink** (React for terminals) for the UI; suits tabs and live counters. Dropped: simple sequential prompts | Recommended and chosen by the user (2026-12-30) |
| 4 | **A "message the lead" field** on the idle screen and in a batch (host 0002 decision 14); the lead's reply shows in the client | The user's request (2026-12-30) |
| – | Shared decisions about questions, batches and routing are in [host 0002](../../../host/features/0002-store-and-routing/README.md#decisions) | Decided together |

## Database
No store of its own. Keeps answers typed but not submitted locally, so a reconnect can restore them (host 0001 decision 8).

## Open questions
None.

## Testing
Component tests of the batch tabs and review page (ink-testing-library): pre-selected recommendation, Other, skip, pass, submit rules; idle screen counters; restoring typed answers after a reconnect. Manual try in a real terminal on Windows.

## Implementation notes
Not built yet.

## Commits
| Commit | Date | Release | Change |
|---|---|---|---|
