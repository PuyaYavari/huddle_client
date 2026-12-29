# Command runner (client)

**Status:** Discussing (started 2026-12-29) · discussed together with host 0004 Git, builds and commands; the shared decisions are kept there · **Project:** client (`client/`)
**Related:** host 0004 Git, builds and commands
**Product feature:** [0001 Core design](../../../features/0001-core-design/README.md)

## Goal
Running the host’s commands with the developer’s approval.

## Requirements and design
Carried over from product feature 0001 (decision numbers refer to it):
- Show each command; the developer approves or declines; kinds of command can be marked always allowed (decision 6).
- Fetch the exact commit from the host (read-only, never from GitHub with write access, no push command) and run the project's run command (decisions 19, 20).
- Send back exit code, trimmed output, logs, screenshots (decision 5).
- Never commits or pushes the codebase (decision 18). The developer may change the local copy to try things, and send it as a **recommended code change** (diff against the fetched commit + a note, text files only with a size limit) (product decision 28; host 0003 decision 6).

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
