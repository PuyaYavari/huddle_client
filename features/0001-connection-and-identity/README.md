# Connection and identity (client)

**Status:** In progress (building since 2026-12-29; agreed 2026-12-29) · decided together with host 0001 Connection and protocol; the shared decisions are kept there · **Project:** client (`client/`)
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
Built 2026-12-29 (TypeScript on Node 24+, `ws`; the schemas come from `../host/protocol`, a local-path dependency, host 0001 decision 5).
- **Code:** `src/connection.ts` (the `Connection` class: hello or join, reconnect with back-off 1 s → 30 s, ping every 15 s and reconnect after 45 s of silence, requests with replies, state-query handlers with `client` built in, stops for good when refused); `src/config.ts` (token file, address normalizing); `src/cli.ts`.
- **Commands:** `huddle join <address> <code>`, `huddle connect [address]`, `huddle hosts`. The address can be a Tailscale name or IP with an optional port (default 7420). **Owner actions are typed into the connected session** (`invite <name> [--owner]`, `invite --for <name>`, `revoke <name>`, `developers`, `status`, `help`, `quit`), over its one connection: the first version had them as separate commands, and the end-to-end try showed each one opened a second connection that, by one device per developer, closed the running session. Client 0002's screen will take over this prompt.
- **Token file:** `hosts.json` in `%APPDATA%\Huddle\client` (macOS `~/Library/Application Support/Huddle/client`, Linux `$XDG_CONFIG_HOME/huddle/client`; `HUDDLE_CLIENT_HOME` overrides), one entry per host joined, the last one the default; written with mode 600 via a temp file and rename (on Windows the profile folder's permissions keep it private). The token is removed when the host refuses it as unknown, revoked or replaced by a new device; a `duplicate` refusal keeps it.
- **Unsubmitted answers** are kept with client 0002, which brings batches.
- **Tests:** `test/connection.test.ts` (6, against a real host on localhost from `../host/server/dist`: join then reconnect with the token after a host restart, no retry after a refusal, state queries, owner requests and errors, status, address normalizing, token file).

## Commits
| Commit | Date | Release | Change |
|---|---|---|---|
| [f9b4f83](https://github.com/PuyaYavari/huddle_client/commit/f9b4f83c3568f3821f09e5f829e4f0d30c4c0666) | 2026-12-29 | – | Built: connection, token file, CLI, tests |
