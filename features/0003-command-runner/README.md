# Command runner (client)

**Status:** In progress (agreed 2026-12-30; started 2026-12-29) · discussed together with host 0004 Git, builds and commands; the shared decisions are kept there · **Project:** client (`client/`)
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
| – | Shared decisions are in [host 0004](../../../host/features/0004-git-builds-and-commands/README.md#decisions) | Decided together |

## Database
No host store of its own. Keeps its clone per codebase (host 0004 decision 2) and its allow-list (command name + the allowed text, decision 8) in its config folder.

## Open questions
None (discussed together with host 0004).

## Testing
See host 0004 Testing (the same tests cover both sides); plus component tests of the approval prompt and the Report box.

## Implementation notes
Not built yet.

## Commits
| Commit | Date | Release | Change |
|---|---|---|---|
