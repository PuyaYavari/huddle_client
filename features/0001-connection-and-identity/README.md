# Connection and identity (client)

**Status:** Discussing (started 2026-12-29) · decided together with host 0001 Connection and protocol; the shared decisions are kept there · **Project:** client (`client/`)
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
To be discussed.

## Open questions
Kept in [host 0001](../../../host/features/0001-connection-and-protocol/README.md#open-questions) while the two are discussed together.

## Testing
To be discussed.

## Implementation notes
Not built yet.

## Commits
| Commit | Date | Release | Change |
|---|---|---|---|
