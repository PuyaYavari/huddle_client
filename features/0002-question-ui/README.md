# Question UI (client)

**Status:** Discussing (started 2026-12-29) · **Project:** client (`client/`)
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

## Database
To be discussed.

## Open questions
1. To be raised in this feature's discussion.

## Testing
To be discussed.

## Implementation notes
Not built yet.

## Commits
| Commit | Date | Release | Change |
|---|---|---|---|
