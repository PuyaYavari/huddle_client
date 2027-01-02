# Question UI (client)

**Status:** Done (2026-12-29; agreed 2026-12-30) · discussed together with host 0002 Store and routing; the shared decisions are kept there · **Project:** client (`client/`)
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
The question messages of host 0002 (protocol 1.2), listed in [host 0002](../../../host/features/0002-store-and-routing/README.md#api).

## Decisions
| # | Decision | Why |
|---|---|---|
| 1 | **Tabs: one question at a time, then a review page,** like AskUserQuestion: arrow keys between questions, options with the recommended one pre-selected, Other (multi-line), skip with a reason, pass, "question about this"; the review page lists all answers with **Submit** and **Submit and get next batch**. Dropped: all questions on one scrolling page | Recommended and chosen by the user (2026-12-30) |
| 2 | **The idle screen shows** how many questions are waiting for you (e.g. "3 questions waiting (2 topics)", live, next to **Get next question batch**), the host status (running / paused / offline) and who's online. Dropped: desktop notifications | Recommended and chosen by the user (2026-12-30) |
| 3 | **Ink** (React for terminals) for the UI; suits tabs and live counters. Dropped: simple sequential prompts | Recommended and chosen by the user (2026-12-30) |
| 4 | **A "message the lead" field** on the idle screen and in a batch (host 0002 decision 14); the lead's reply shows in the client | The user's request (2026-12-30) |
| 5 | **Unsent answers outlive their batch** (2027-01-02): a choice made but not sent is kept on that device and filled in again when the same question comes back, also in another batch, if its text and options are unchanged. Nothing is sent until you submit; sent answers are forgotten. Dropped: sending each answer at once (no review before sending, a bigger change); answering again | An owner's answer was lost when the batch was taken back after the hand-on time (host 0002 decision 19). Recommended and chosen by the user |
| – | Shared decisions about questions, batches and routing are in [host 0002](../../../host/features/0002-store-and-routing/README.md#decisions) | Decided together |

## Database
No store of its own. Keeps answers typed but not submitted locally, so a reconnect can restore them (host 0001 decision 8).

## Open questions
None.

## Testing
Component tests of the batch tabs and review page (ink-testing-library): pre-selected recommendation, Other, skip, pass, submit rules; idle screen counters; restoring typed answers after a reconnect. Manual try in a real terminal on Windows.

## Implementation notes
Built 2026-12-29 with Ink 8 and React 19.
- **Code:** `src/session.ts` (`Session`: state for the screens, drafts, actions, owner commands; testable through a `Transport` fake); `src/ui/App.tsx` (header with host state and who's online, idle screen, notices), `BatchScreen.tsx` (tabs and review), `TextBox.tsx` (one-line and multi-line fields), `CollisionScreen.tsx`, `OwnerScreen.tsx`; `src/cli.ts` opens the screen for `join` and `connect` (it needs an interactive terminal).
- **Keys:** idle: `g` get next question batch, `m` message the lead, `o` owner screen (owner only), `q` quit. Batch: ←/→ or Tab between tabs, ↑/↓ move, Enter chooses (single choice, then on to the next tab), Space ticks (multi-select), the last row is Other… (multi-line), `s` skip with a reason, `p` ask someone else (optional reason), `c` question about this, `m` message the lead, `a` back to answering. Multi-line fields: Enter adds a line, Ctrl+D sends, Esc cancels. Review: ↑/↓ between Submit and Submit and get next batch, Enter sends; Submit waits until every question is handled.
- **The recommended option is pre-selected** on every question, so a batch can be accepted as it comes (like AskUserQuestion).
- **Owner screen:** one command line (`queue`, `handon <id> [name]`, `activity [n]`, `invite`, `revoke`, `developers`, `status`, `help`), replacing client 0001's typed prompt.
- **Drafts** are kept per host in `drafts/<host>.json` in the client's config folder and restored when the same batch comes back (reconnect or restart). Since 0.7.1 the file also has `kept`: up to 100 unsent drafts by question, with what was asked, which outlive their batch (decision 5); `drafts` stays the open batch's, which the project switcher's dot shows.
- **Notices** at the bottom: the lead's replies (pink), questions taken back (yellow), submit results.
- **Tests:** `test/session.test.ts` (6) and `test/ui.test.tsx` (11, ink-testing-library: idle counter and status, offline header, tabs and review, Other multi-line, multi-select, skip and pass, clarification with the reply in place, handed-on context, message to the lead from idle and from a batch, collision side, owner decision and owner screen). Client total 23.
- **Live try 2026-12-29** in real Windows terminals: see host 0002. Confirmed working by the owner.

## Commits
| Commit | Date | Release | Change |
|---|---|---|---|
| [7c07569](https://github.com/PuyaYavari/huddle_client/commit/7c07569fbf87e5a33abf81988ec5b07103670b59) | 2026-12-29 | – | Built: Ink screens, session with drafts, tests |
| [6f24d26](https://github.com/PuyaYavari/huddle_client/commit/6f24d26f8c1e8ded6c0460199e6d70ad75892d9d) | 2027-01-02 | 0.7.1 | Decision 5: unsent answers outlive their batch |
