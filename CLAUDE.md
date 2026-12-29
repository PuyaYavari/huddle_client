# Huddle client

What each developer runs to connect to a host: shows questions, sends answers, and runs the commands the host asks for, sending back the results. Never talks to Claude and needs no Claude account. Product goal, architecture, settled decisions and how we work (including the development process): see the workspace root `../CLAUDE.md`. Feature logs (decisions, reasons, scenarios, commits): `features/`. Related projects (siblings of this folder): `../host`: the central agent the client connects to.

## Status
0001 Connection and identity and 0002 Question UI are Done (2026-12-29). 0003 Command runner is Done too (2026-12-29; Adrian ran `run-game` on PuyaCraft from his own PC).

## Stack
TypeScript (ESM, strict, JSX) CLI on **Node 24 or newer**, `ws`, Ink 8 + React 19, Vitest with ink-testing-library. The protocol schemas come from `../host/protocol` (local-path dependency): build the host first. Later maybe a web or VS Code client.

## Code structure
- `src/connection.ts`: the `Connection` class (sign-in, reconnect, heartbeat, requests, state-query handlers).
- `src/config.ts`: the token file per host and address normalizing.
- `src/session.ts`: the `Session` (state for the screens, drafts on disk, actions, owner commands; takes a `Transport`, so tests use a fake).
- `src/workspace.ts`: `GitWorkspace`, the client's own clone of the host's codebase in `<config>/clones/<host>` (or `HUDDLE_CLONES`): fetches the exact commit from the host (submodules too), stashes local changes first, runs commands, collects the declared files, builds the diff of a recommended change. No push.
- `src/allowlist.ts`: named commands the developer always allows, with the allowed text (`<config>/allowed.json`).
- `src/ui/`: `App.tsx` (header, idle screen, notices), `CommandScreen.tsx` (a command from the host: approve, output, report), `BatchScreen.tsx` (tabs and review), `TextBox.tsx`, `CollisionScreen.tsx`, `ApprovalScreen.tsx` (the owner approves an outward step, host 0003), `OwnerScreen.tsx`.
- `src/cli.ts`: `huddle join | connect` open the screen (needs an interactive terminal); `huddle join ... --dir <folder>` and `huddle dir <folder>` choose the folder of the developer's copy (checked by `unusableDir`: missing, empty or a clone from this host); `huddle hosts` lists hosts with their folders.
- `test/dir.test.ts` (the chosen folder), `test/connection.test.ts` (against a real host on localhost, imports `../host/server/dist`), `test/session.test.ts`, `test/ui.test.tsx` (ink-testing-library; `test/fakes.ts` has the fake transport and key codes).

## Conventions
- Never talks to Claude, never commits or pushes (product decisions).
- One connection per running client: anything the user does while connected goes over it (one device per developer).

## Commands
- In `../host`: `npm install && npm run build` first.
- `npm install`, `npm run build`, `npm test`.
- `node dist/cli.js join <host address> <invite code> [--dir <folder>]`, then `node dist/cli.js connect`. The copy of the codebase goes in the chosen folder (default `<config>/clones/<host>`); move it with `node dist/cli.js dir <folder>`.
