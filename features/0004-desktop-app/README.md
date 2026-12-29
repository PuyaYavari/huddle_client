# Desktop app (client)

**Status:** In progress (agreed 2026-12-29; started 2026-12-29) · discussed together with host 0005 Serving the app · **Project:** client (`client/`)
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
| 1 | **A batch shows one question per step, then a review page:** a step bar on top (click to jump), options as radio buttons or checkboxes with the recommended one first, Other with a text box, Skip / Pass / Ask the lead; the last step lists all answers with the two submit buttons. Dropped: all questions on one scrolling page | Recommended and chosen (2026-12-29); like AskUserQuestion and the terminal tabs |
| 2 | **Getting noticed from the tray:** the tray icon shows a badge and the window's taskbar button flashes until it's opened, which shows the banner. No desktop notification in the first version. Dropped: bringing the window to the front (jumps over other work); tray icon only (easy to miss) | Recommended and chosen (2026-12-29) |
| 3 | **Commands section:** live scrolling output (the whole output, kept on the machine; the host still gets the last 200 lines and the declared files) with Stop; the Report box beside it; a history of past commands (name, when, exit code, files sent; click to see the output again). Not in the first version: editing the always-allowed list | Recommended and chosen (2026-12-29) |
| 4 | **Changes section:** a note and **Send as recommendation** (text files only, within the size limit of host 0004; binary files listed as not sendable), and past recommendations with their outcome (accepted with the commit, or rejected with the reason). Not in the first version: a per-file diff view before sending; restoring what the client put aside | The user's choice (2026-12-29): the recommended diff view and stash restore were left out |
| 5 | **Messages section: one conversation with the lead:** your messages and its replies, plus the clarifications you asked on questions and their answers, in time order, with a text box at the bottom. Dropped: only a box to write (replies as notices) | Recommended and chosen (2026-12-29) |
| 6 | **Owner section** (owner only): open questions (who has them, how long, hand on); invites (name and role → the code plus a ready message with the download link and code, to copy into a chat); developers (online state, last seen, revoke a device); the activity log and the build jobs with Cancel | Recommended and chosen (2026-12-29) |
| 7 | **First start:** step 1 host address and invite code (or paste the invite message, which holds both); step 2 the folder of your copy (default `Documents\Huddle\<codebase>`, new or empty); step 3 the checks from `huddle.json` with hints, skippable and rerun from the status bar. Dropped: address and code only, the rest later | Recommended and chosen (2026-12-29) |
| 8 | **Settings is a page opened from the status bar or the tray:** the project folder (move it), start with Windows, rerun checks, leave this host. Dropped: a Settings section in the sidebar | Recommended and chosen (2026-12-29) |
| 9 | **The host's welcome names the newest app version** (and the host tells connected apps when the owner publishes one); the app compares and shows "Update and restart" in the status bar, or only the update when the protocol's major version differs; electron-builder downloads from the host's URL with the token. Dropped: polling the update URL every hour (slower to notice) | Recommended and chosen (2026-12-29) |
| 10 | **The host sends the Messages history:** its store already holds the developer's messages, the lead's replies and clarifications; the app asks for its own history on connect, so it survives reinstalls and a new device. Dropped: keeping it in the app's config folder | Recommended and chosen (2026-12-29) |
| 11 | **Publishing a build:** the owner runs `npm run dist` in `client/`, then `huddle-host publish-app`, which copies the installer and `latest.yml` into `<data>/app`, keeps the last 3 builds for rollback, and tells connected apps. Dropped: serving the client's build folder directly (a broken half-build would be offered) | Recommended and chosen (2026-12-29) |
| 12 | **`requires` names known tools with a minimum version,** e.g. `"requires": {"java": ">=17"}`; the app knows how to find and read the versions of java, node, python and dotnet, with an install hint for each (e.g. `winget install EclipseAdoptium.Temurin.21.JDK`); more tools can be added to the app later. Dropped: any command with an expected output (harder to write and to give hints for) | Recommended and chosen (2026-12-29) |

## Design
- **IPC bridge:** the main process owns the `Session` and pushes its state to the window as snapshots on every change; the window calls a fixed list of actions (the `Session`'s public methods: answer, submit, skip, pass, clarify, message, decide command, report, stop, recommend, owner actions; plus setup, settings, update). A `preload` script exposes only these through `contextBridge`; the window has no Node and loads only the app's own files (a content security policy forbids remote content). Text from the host is rendered as text, never as HTML.
- **Update flow:** welcome (or a later `app.available`) → status bar "Update to X" → electron-builder downloads from `http://<host>:7420/app/` with the token → "Restart to update"; when the major protocol version differs the app shows only the update screen. An interrupted download is retried; a failed update leaves the old app working.
- **The invite message** (owner section): "Join Huddle: install from http://<host>:7420/download, then start Huddle and paste this message. Host: <host> · Code: XXXX-XXXX (single use, until <time>)". Setup recognises it when pasted.
- **Default folder:** `Documents\Huddle\<codebase name>`; the welcome gives the codebase name (host 0005).

## Testing
- **Core** (Vitest): `test/session.test.ts`, `test/commands.test.ts` (commands and recommended changes), `test/dir.test.ts` (the chosen folder), `test/connection.test.ts` (against a real host on localhost).
- **Screens** (React Testing Library in jsdom, `test/screens.test.tsx`, 8 tests): the app rendered against a real `Session` (fake transport and workspace) behind a fake `window.huddle`. Setup from a pasted invite; a batch step by step (recommended first, a multi-select tick that survives typing Other, a skip that needs a reason, the review, the answers sent); asking the lead about a question; a command asked, run once with live output, a report, then the history; declining a one-off; a message to the lead; Owner only for the owner, an approval from its banner; an update offered, and the update-only screen for an incompatible host.
- **End to end** (Playwright for Electron, `e2e/app.spec.ts`, 2 tests): the real app against a real host started in-process from `../host/server/dist` on a sample codebase: a developer's setup, a question batch, a command with live output and its result, messages, an update offered after `publish-app`; the owner's invites and developers. Screenshots of each step go to `test-results/screens/`. With `HUDDLE_E2E_EXE=release/win-unpacked/Huddle.exe` the same tests run the **packaged** app with git taken off its PATH, so its bundled MinGit has to do the fetching (passed 2026-12-29).
- 29 Vitest tests in all, plus the 2 end-to-end tests.
- **Not tried yet:** the self-update of an installed app (installing 0.2.0, publishing a newer build on the host, updating and restarting), and the real try by Puya and Adrian on the PuyaCraft host.

## Implementation notes
- **Folders:** `src/core/` the client core carried over from the terminal client (`connection`, `config`, `session`, `workspace`, `allowlist`) plus `drafts.ts` (pure draft helpers, shared with the window), `requires.ts` (finds java/node/python/dotnet and reads their versions; java checks `JAVA_HOME` first and reads `1.8` as 8) and `invite.ts` (the invite message and parsing it back); `src/main/` the Electron main process (`index.ts`: window, tray, taskbar flash, auto-updater, the IPC handlers; `service.ts`: `ClientService`, which owns the `Session` and the settings in `<config>/app-settings.json`); `src/preload/` the bridge; `src/shared/api.ts` the bridge's types and the list of allowed calls; `src/renderer/` the React window (`App.tsx` shell, sidebar, banners, status bar; `screens/` Questions, Commands, Changes, Messages, Owner, Setup, Settings).
- **The terminal client is removed** (decision 18): `src/cli.ts`, the Ink screens in `src/ui/`, their tests and the typed owner console (`Session.command`) are gone; the owner's actions use `Session.ownerRequest` with a fixed list of message types.
- **Session additions:** the codebase name, its `requires`, an offered update (`required` when the protocol's major version differs), the message history from the host (refreshed after the welcome, replies and sends), command output kept on the machine (up to 5000 lines) with exit code and times, what a command is missing (an always-allowed command doesn't run by itself if something is missing), finished commands trimmed to the last 20, and the recommendations sent from here with their outcome (`<config>/recommendations/<host>.json`).
- **Build:** electron-vite 6 (Vite 7, since Vitest 3 works only with Vite up to 7), main and preload as CommonJS (`.cjs`) with `@huddle/protocol` and zod bundled in; React 19 window. Window security: context isolation, sandbox, no Node, a content security policy, navigation and new windows blocked; only the app's own window may call, and only the listed actions.
- **Packaging:** electron-builder 26, NSIS one-click per-user installer `release/Huddle-Setup-<version>.exe` (155 MB with MinGit), unsigned (product 0002 decision 8); `npm run dist` fetches MinGit first (`scripts/fetch-mingit.mjs`, latest Git for Windows release, into `resources/mingit`, not committed). In the packaged app `HUDDLE_GIT` points at the bundled `git.exe`. Icons are generated (`scripts/make-icons.mjs`).
- **Auto-update:** electron-updater's generic provider, pointed at the joined host's `/app/` with the token as a Bearer header; only in the packaged app.
- **npm 12** runs install scripts only when allowed: `allowScripts` lists esbuild and electron-winstaller; Electron's own binary is fetched with `node node_modules/electron/install.js` after a fresh install.
- `CLIENT_VERSION` and the app's version are 0.2.0.

## Open questions
None.

## Database
None (the config folder is unchanged).

## Commits
| Commit | Date | Release | What |
|---|---|---|---|
| [cad24e7](https://github.com/PuyaYavari/huddle_client/commit/cad24e70a81e0e732a8af1ab811a4423438eb959) | 2026-12-29 | – | The Electron app replaces the terminal client: core, main process, window, tests, installer |
