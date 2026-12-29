# Desktop app (client)

**Status:** Discussing (started 2026-12-29) · discussed together with host 0005 Serving the app · **Project:** client (`client/`)
**Related:** host 0005 Serving the app
**Product feature:** [0002 Graphical UI](../../../features/0002-graphical-ui/README.md)

## Goal
Replace the terminal client with an Electron desktop app for developers and the owner (product 0002 decisions 1–3), covering everything the terminal client does plus setup and joining (decision 4).

## Carried over from product 0002
- **Form:** Electron; the client core (connection, session, workspace, allow-list, config, with their tests) runs in the main process; the window is React, isolated from Node (context isolation, no Node integration), talking to the core over a narrow IPC bridge (decisions 2, 9, 10).
- **Screens:** a sidebar with Questions (with a count), Commands, Changes, Messages, Owner (owner only); a status bar with the host's state and who's online; a waiting command or approval comes to the front with a banner (decision 12). Look follows Windows' light/dark setting (decision 16).
- **First version:** question batches (tabs, options with the recommended one first, Other, skip/pass, ask the lead, review page with the two submit buttons), clarifications, messages to the lead, collisions, commands with approval, output and Report, recommended changes, owner screens (open questions, hand on, log, invites, approvals, jobs); setup and joining (decision 4).
- **Tray:** closing the window keeps the app connected; the tray icon shows the state and the number of waiting questions; quit from the tray menu; optional start with Windows (decision 11).
- **Setup:** host address and invite code, the project folder (host 0004 decision 9), checks of what the codebase's `huddle.json` `requires` (e.g. Java 17+), also before each command (decision 14).
- **Bundled MinGit** for the copy of the codebase (decision 13).
- **Installer and updates:** electron-builder, Windows (NSIS), unsigned; updates from the host it's connected to: offered at once, required only when the protocol's major version differs (decisions 5–8, 15, 17).
- **Moving over:** same config folder, no new join; the Ink client is removed once the app does everything (decision 18).
- **Testing:** the core's tests stay; React Testing Library screen tests against a fake session; Playwright for Electron end-to-end against a real host on localhost; a real try by Puya and Adrian (decision 20).

## Decisions
| # | Decision | Why |
|---|---|---|

## Open questions
1. The details of each screen (questions, commands, changes, messages, owner, setup).
2. The IPC bridge: what the window may ask the core.
3. The update flow in the app.

## Database
None (the config folder is unchanged).

## Commits
| Commit | Date | Release | What |
|---|---|---|---|
