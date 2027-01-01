# Huddle client

The apps developers use to work with a project's lead:
- **the desktop app** (Electron, Windows): the lead's questions and your answers, commands the lead asks your machine to run, recommended changes, messages, progress and planning, the owner's approvals, and the hub owner's settings;
- **the phone app** (a PWA built from the same code): questions, messages, planning and approvals on the go. Work that needs a PC waits for your PC.

The apps never talk to Claude and need no Claude account. They connect to a [hub](https://github.com/PuyaYavari/huddle_hub) over Tailscale.

Part of **Huddle**: one Claude agent, several developers. Setup, user guide and architecture are in the [root repository](https://github.com/PuyaYavari/Huddle_Root).

## Getting the app
Install it from your hub's download page, `http://<hub>:7420/download`, and paste the invite message you were sent. The installer isn't signed, so Windows may say "Windows protected your PC": choose More info → Run anyway. The app updates itself from the hub. See the [user guide](https://github.com/PuyaYavari/Huddle_Root/blob/master/docs/user-guide.md).

## Build and test
Node.js 24 or newer, git. The client uses the host and the hub by path, so check all three out side by side (the root repository does this with submodules) and build them first.
```sh
cd ../host && npm install && npm run build
cd ../hub && npm install && npx tsc -p .
cd ../client && npm install
npm test                                  # typecheck + Vitest
npm run dev                               # the desktop app with hot reload
npm run build:app && npm run build:mobile
npx playwright test                       # end to end: desktop and phone (Windows, Edge)
npm run dist                              # the installer in release/
```
Code structure and conventions: [CLAUDE.md](CLAUDE.md). Decisions and their reasons: [features/](features/README.md).

## Contributing
See [CONTRIBUTING.md](https://github.com/PuyaYavari/Huddle_Root/blob/master/CONTRIBUTING.md) in the root repository. Security problems: [SECURITY.md](SECURITY.md).

## Licence
[MIT](LICENSE)
