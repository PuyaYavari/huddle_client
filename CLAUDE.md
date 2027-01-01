# Huddle client

The Huddle desktop app each developer runs to connect to a host: shows questions and sends answers, runs the commands the host asks for and sends back the results, sends recommended changes, and gives the owner their screens. Never talks to Claude and needs no Claude account. Product goal, architecture, settled decisions and how we work (including the development process): see the workspace root `../CLAUDE.md`. Feature logs (decisions, reasons, scenarios, commits): `features/`. Related projects (siblings of this folder): `../host`: the central agent the client connects to, which also serves this app's installer and updates.

## Status
0001 Connection and identity, 0002 Question UI and 0003 Command runner are Done (2026-12-29). 0004 Desktop app (the Electron app replacing the terminal client) is Done (2026-12-30). 0005 Progress and planning is Done (2027-01-01; app 0.3.3). 0006 Projects (the hub: picker, switcher, the hub owner's view) is being discussed.

## Stack
Electron 45 desktop app, TypeScript (strict), React 19 for the window, electron-vite 6 (Vite 7), electron-builder 26 (Windows NSIS installer, unsigned), electron-updater (updates from the joined host), `ws`. Node 24 or newer to build. Tests: Vitest (core), React Testing Library in jsdom (screens), Playwright for Electron (end to end). The protocol schemas come from `../host/protocol` (local-path dependency, bundled into the app): build the host first. The app brings its own git (MinGit) in the installer.

## Code structure
- `src/core/`: the client core, no Electron. `connection.ts` (`Connection`: sign-in, reconnect, heartbeat, requests), `config.ts` (token and folder per host, in `%APPDATA%\Huddle\client` or `HUDDLE_CLIENT_HOME`), `session.ts` (`Session`: the state the window shows, drafts on disk, every action; takes a `Transport`, so tests use a fake), `workspace.ts` (`GitWorkspace`: the developer's copy of the codebase in `<place>\<codebase>`, cloned as soon as the place is picked, fetched from the host at an exact commit, local changes stashed first; runs commands, collects files, builds the diff of a recommended change; hooks refuse commits and pushes; `LocalWorkspace`: the codebase itself when the app runs on the host's computer; git is `HUDDLE_GIT` or `git`), `allowlist.ts` (commands always allowed, with their text), `drafts.ts`, `requires.ts` (checks java/node/python/dotnet versions against `huddle.json`'s `requires`), `invite.ts` (the invite message).
- `src/main/`: the Electron main process. `index.ts` (window, tray with a waiting count, taskbar flash, auto-updater, IPC handlers checked against the allowed calls and the sender, single instance, `--hidden` for start with Windows, `HUDDLE_USER_DATA` for tests), `service.ts` (`ClientService`: joins with the invite, then on the welcome uses the codebase itself (host's computer), the known folder, or asks for a place (the `folder` phase); owns the `Session`, settings, folder moves, checks).
- `src/preload/index.ts`: exposes `window.huddle` (the calls in `src/shared/api.ts`) and nothing else.
- `src/shared/api.ts`: the bridge's types (`Snapshot`, `HuddleApi`) and `CALLS`, the only actions the window may call.
- `src/renderer/`: the window (React). `src/App.tsx` (setup or the shell: sidebar, banners, status bar), `src/screens/` (Questions, Commands, Changes, Messages, Progress, Planning, Owner, Setup, Settings; `Markdown.tsx` renders the lead's markdown as React elements, never HTML; `Diff.tsx` shows unified diffs folded per file), `src/styles.css` (follows the system's light/dark setting).
- `scripts/`: `make-icons.mjs` (generates `resources/*.png`), `fetch-mingit.mjs` (MinGit into `resources/mingit`, not committed).
- Tests: `test/` (Vitest: `session`, `commands`, `dir`, `connection` against a real host on localhost, `screens.test.tsx` with React Testing Library; `fakes.ts`), `e2e/app.spec.ts` (Playwright: the real app against a real in-process host; `HUDDLE_E2E_EXE=release/win-unpacked/Huddle.exe` runs the packaged app with git off its PATH).

## Conventions
- Never talks to Claude, never commits or pushes (product decisions).
- One connection per running app (one device per developer).
- The window has no Node: everything goes through the listed calls; text from the host is shown as text, never as HTML.
- The app reads the same config folder the terminal client used, so joined hosts carry over.

## Commands
- In `../host`: `npm install && npm run build` first.
- `npm install` (npm 12 runs only the install scripts in `allowScripts`; after a fresh install run `node node_modules/electron/install.js` if Electron's binary is missing). On Puya's machine put caches on D: (`npm_config_cache=D:\npm-cache`, `ELECTRON_CACHE=D:\ElectronCache`, `ELECTRON_BUILDER_CACHE=D:\ElectronBuilderCache`).
- `npm test` (typecheck + Vitest), `npm run dev` (the app with hot reload), `npm run build:app` then `npx playwright test` (end to end).
- `npm run dist`: MinGit + build + `release/Huddle-Setup-<version>.exe`. Then on the host machine `node ../host/server/dist/cli.js publish-app --codebase <dir>` puts it on the host's download page and offers it to connected apps. Raise `version` in `package.json` (and `CLIENT_VERSION` in `src/core/connection.ts`) for each published build.
