# Connection and identity (client)

**Status:** Agreed (2026-12-29; started 2026-12-29) · decided together with host 0001 Connection and protocol; the shared decisions are kept there · **Project:** client (`client/`)
**Related:** host 0001 Connection and protocol
**Product feature:** [0001 Core design](../../../features/0001-core-design/README.md)

## Goal
Connecting to a host over Tailscale with an invite token, and showing the host’s state.

## Requirements and design
Carried over from product feature 0001 (decision numbers refer to it):
- Enter an invite once; store the token (decision 11).
- Show host offline (work stops, decision 15) and host paused: usage limit (decision 25).
- Answer the host's state queries (e.g. which commit is checked out); the host stores no client state (decision 22).

## API
To be discussed.

## Decisions
| # | Decision | Why |
|---|---|---|
| – | Shared decisions about the connection and protocol are in [host 0001](../../../host/features/0001-connection-and-protocol/README.md#decisions) | Decided together |

## Database
No host store changes from the client. The client keeps its token in a user-only file in the user's config folder (host 0001 decision 13), and answers typed but not submitted, so a reconnect can restore them (decision 8).

## Open questions
None (discussed together with host 0001).

## Testing
See host 0001 decision 14 (the same tests cover both sides).

## Implementation notes
Not built yet.

## Commits
| Commit | Date | Release | Change |
|---|---|---|---|
