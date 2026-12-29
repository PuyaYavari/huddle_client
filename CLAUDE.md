# Huddle client

What each developer runs to connect to a host: shows questions, sends answers, and runs the commands the host asks for, sending back the results. Never talks to Claude and needs no Claude account. Product goal, architecture, settled decisions and how we work (including the development process): see the workspace root `../CLAUDE.md`. Feature logs (decisions, reasons, scenarios, commits): `features/`. Related projects (siblings of this folder): `../host`: the central agent the client connects to.

## Status
Feature 0001 Connection and identity is Done (tried live on 2026-12-29; a try from a second computer is in the root plan). 0002-0003 are agreed, not built.

## Stack
TypeScript (ESM, strict) CLI on **Node 24 or newer**, `ws`, Vitest; Ink comes with feature 0002. The protocol schemas come from `../host/protocol` (local-path dependency): build the host first. Later maybe a web or VS Code client.

## Code structure
- `src/connection.ts`: the `Connection` class (sign-in, reconnect, heartbeat, requests, state-query handlers).
- `src/config.ts`: the token file per host and address normalizing.
- `src/cli.ts`: `huddle join | connect | hosts`, and the prompt inside a connected session (owner actions).
- `test/connection.test.ts`: tests against a real host on localhost (imports `../host/server/dist`).

## Conventions
- Never talks to Claude, never commits or pushes (product decisions).
- One connection per running client: anything the user does while connected goes over it (one device per developer).

## Commands
- In `../host`: `npm install && npm run build` first.
- `npm install`, `npm run build`, `npm test`.
- `node dist/cli.js join <host address> <invite code>`, then `node dist/cli.js connect`.
