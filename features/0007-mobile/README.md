# Mobile

**Status:** Done (2027-01-01; confirmed by the owner on the phone); agreed 2027-01-01; broken down from product 0005 on 2027-01-01) · **Project:** client (`client/`)
**Related:** hub 0002 Phones, host 0008 PC-only work
**Product feature:** [0005 Mobile app](../../../features/0005-mobile-app/README.md)

## Goal
The phone's app: a web app served by the hub, built from the same React components and core as the desktop app, doing everything that doesn't need the codebase; plus the PC app's side of phones.

## Carried over from product 0005
- **A PWA built in the client repo** as a second target next to the desktop app (decisions 7, 15): the same components and the core parts that need no Node or git.
- **Android first, iOS later** (decision 1).
- **What the phone does** (decision 11): question batches (answer, skip, clarify; not `needsPc` ones), Messages, Progress, Planning (topics, proposals, reordering), the owner's approvals, the whole Hub section. Not: commands, trying builds, recommended changes, the folder and checks.
- **A menu drawer like the desktop sidebar** (decision 17), one column.
- **The lock: fingerprint or screen lock every time the app opens** (decisions 14, 16), through WebAuthn with a passkey made at pairing.
- **Pairing once with the QR** (decisions 3, 5, 18): the PC app's Settings > Add a phone shows it; the phone opens `/m/`, pairs, offers "Install app" and asks for notifications; later it opens and connects on its own sign-in.
- **One connection at a time** (decisions 4, 6): the other device shows "In use on your phone/PC" with "Use here"; the PC takes over when used.
- **Waiting for your PC** (decision 10): a list on the phone with what and why, and a count; the PC app opens on what waited, with a banner; notifications for new PC-only items.
- **Switching mid-batch** (decision 19): the batch follows; unsent drafts stay on their device, and the other says "You have unsent answers on your PC/phone".
- **Updates:** the phone loads the new version on its next open (decision 18); app 0.5.0 carries the mobile build (decision 22).
- **Testing** (decision 21): Playwright in a phone-sized Chromium against a real hub (pairing, the lock with a virtual authenticator, batches, waiting for the PC, switching devices, the Hub section); trying it on the owner's Android phone before Done.

## Decisions
| # | Decision | Why |
|---|---|---|
| 1 | **Drafts on the phone are kept in the browser's storage (IndexedDB) per project**, so they survive closing the app and stay on the phone (product decision 19). The core's draft code gets a storage interface: files on the PC, IndexedDB on the phone. Dropped: memory only | Recommended and chosen (2027-01-01) |
| 2 | **A failed or cancelled fingerprint shows "Unlock" again, nothing else; a phone without biometrics or a screen lock can't pair** (it can't make the passkey), and pairing explains how to set a screen lock first. Dropped: using the app without a lock | Recommended and chosen (2027-01-01) |
| 3 | **Tapping a notification opens the matching place after the fingerprint**: new questions → that project's Questions; needs your PC → Waiting for your PC; an approval → Owner > Approvals; a Planning reply → that topic; the project switches if needed. Dropped: always the start | Recommended and chosen (2027-01-01) |
| 4 | **The "Waiting for your PC" list and the PC's banner come from the host's `waitingForPc` status field** | Follows host 0008 decision 6 |
| 5 | **Same screens; the phone implements the same `window.huddle` API in the page.** The React screens already talk only to the `HuddleApi` bridge; the mobile build provides it in the browser (the hub and project connections over the browser's WebSocket, the Session with IndexedDB drafts; no Electron, fs or git). PC-only calls aren't offered and their sections are hidden. Dropped: separate mobile screens | Recommended and chosen (2027-01-01) |
| 6 | **The drawer:** the switcher, Questions (with "Waiting for your PC" at the top), Messages, Progress, Planning, Owner, Hub (hub owner), Settings (notifications, this phone, sign out). Commands and Changes are hidden. Dropped: a separate "Waiting for your PC" section | Recommended and chosen (2027-01-01) |
| 7 | **Notification permission is asked right after pairing**, with a short explanation ("Huddle tells you when questions wait for you or something needs your PC"), and again from Settings > Notifications if declined. Dropped: only from Settings | Recommended and chosen (2027-01-01) |
| 8 | **The PC app's side:** Settings > Phone with "Add a phone" (the QR, the code as text, a 10-minute countdown) and the paired phone with Remove (revokes it alone); an "In use on your phone" screen with "Use here" filling the window while the phone is connected (the tray shows it too), **which also lists what waits for the PC**; a banner "N things waited for your PC" with links when the PC takes over; Hub > Users lists each person's PC and phone, and the hub owner can revoke either | Recommended and chosen (2027-01-01); the owner added that the "in use" screen tells what waits for the PC |

## Open questions
None.

## Built (2027-01-01)
- **The phone app (`src/mobile/`, `vite.mobile.config.ts`, `npm run build:mobile` → `out/mobile`):** the same `App` and screens as the desktop window, served by the hub at `/m/`. `MobileService` implements `window.huddle` in the page (decision 5): pairing, the phone's own sign-in and lock, the hub connection, one project at a time with a single-use ticket per connection (`Connection.resolveAddress`), and the same `Session` without a copy of the codebase. The Node modules the shared core imports are swapped for small browser versions in `src/mobile/shims` (`ws` over the browser's WebSocket, `node:events`, and `node:fs` over `vfs.ts`, files kept in memory and saved to IndexedDB, decision 2). The PC-only calls (commands, changes, the copy, setup, updates) do nothing on the phone.
- **Pairing and the lock (`lock.ts`, decisions 3, 6):** the QR opens `/m/#pair=<code>`; the passkey is made first with the phone's fingerprint or screen lock (no screen lock: pairing explains and stops), then the `pair` sign-in; the code leaves the address bar. Each open asks for the fingerprint (WebAuthn, user verification required); Unlock tries again after a cancel.
- **Notifications (`push.ts`, `public/sw.js`, decisions 4, 7):** a banner "Turn on notifications" until the browser's permission is answered, and Settings > Notifications; the subscription goes to the hub (`hub.push.subscribe`) and is refreshed on each sign-in. The service worker shows the hub's pushes; a tap opens (or focuses) the app at the matching place: questions, the Owner section, or the Planning topic.
- **Screens (`screens/Devices.tsx`):** the phone's drawer (☰ top bar; Commands and Changes left out; a "PC" badge on Questions), "Waiting for your PC" on top of Questions, the lock screen, the phone's Settings (notifications, this phone with sign out). On the PC: "In use on your phone" with what waits for this PC per project and **Use here** (decision 8), the banner "N things waited for your PC" with links, Settings > Phone (QR with `qrcode`, the code as text, the 10-minute countdown, the paired phone with Remove), the devices per person in Hub > Users with sign-out for the hub owner, "N waiting for your PC" on project cards.
- **PC service:** a `refused` with `elsewhere` closes the project and shows the in-use screen; while it shows, the app asks the hub's `/api/cards` every 20 s what waits for it (with its token, without taking the connection); `useHere()` signs in again and reopens the project; `pairPhone()`, `removeDevice()`; devices and the phones' setup from the welcome and `hub.devices`.
- **Server pieces this needed:** the host reports each person's count of PC-waiting work to the hub (`state.waiting[].pc`), the hub puts it on the cards (`ProjectCard.waitingForPc`) and answers `GET /api/cards`; the host refreshes statuses when questions change, so a new PC question reaches the phone's list at once (found by the phone test).
- **App 0.5.0** (`CLIENT_VERSION`, `package.json`); icons for the home screen from `scripts/make-icons.mjs`.
- **Tests:** screens (the in-use screen and Use here, adding a phone with the QR and countdown, the phone's drawer and its waiting list, the lock), the service against a real hub (pairing a phone, in use on the phone with what waits, Use here, removing the phone), `e2e/mobile.spec.ts` (the built phone app in a phone-sized Edge with a virtual fingerprint authenticator, against a real hub: pairing from the QR link, the waiting list next to a batch answered on the phone, the drawer, the lock on reopening without a QR, the PC taking over and Use here, signing the phone out; screenshots in `test-results/screens/phone-*.png`). 63 unit tests, 5 phone and 2 desktop end-to-end tests pass; host 245 and hub 34.

### Differences from the documents
- **The lock after the background:** "each time the app opens" is taken as each time it comes back after 10 s or more in the background (a quick look at the notification shade doesn't lock it). The connections are made again then too, as a phone's sockets die quietly while it sleeps.
- **Notification permission right after pairing** is a banner with a button, not a prompt by itself: browsers show the permission prompt only after a tap.
- **Drafts in IndexedDB** go through a browser version of `node:fs` instead of a new storage interface in the core: the core stays as it is on the PC.
- **The phone e2e runs in Edge** (`channel: "msedge"`), the Chromium every Windows machine has, instead of Playwright's own Chromium (no download on the owner's full C: drive).
- **What waits for the PC on the in-use screen** comes from a small hub endpoint polled every 20 s (the PC has no connection then); not in the documents.

### After trying it on the phone (2027-01-01, app 0.5.1)
The owner used the published app on an Android phone; every screen was then checked over wireless debugging (Chrome DevTools on the phone's page) and fixed:
- **The lock kept the page:** coming back locked the app and, after the fingerprint, opened Questions whatever page was open. The lock now covers the app instead of replacing it (the app under it is `inert` and hidden from screen readers), and the phone remembers the chosen section (`sessionStorage`), so a reload or reconnect returns to it too. Pull-to-refresh is off (`overscroll-behavior`): it reloaded the app, which asked for the fingerprint again.
- **Unlock sometimes did nothing:** the request started by itself on return could stay open without a prompt (the page had no focus yet), and the browser refuses a second one while one is open; the error was swallowed. Now a tap on Unlock cancels an open request and asks again (`AbortController`), a failure says so under the button, and the request on return waits 400 ms for the page's focus.
- **The Unlock button is centred** on the lock screen, as are pairing and its messages.
- **The theme works on the phone:** Follow the phone, Light or Dark, kept on the phone (`localStorage`, it outlives signing out) and applied as `<html data-theme>`; `styles.css` lets an explicit light or dark win over the system's setting.
- **Planning on the phone** shows one pane at a time: the topics and the plan order, then the opened topic or feature with "‹ Topics and plan" to go back. Drag and drop doesn't work with touch, so the owner reorders with ▲ ▼ on each feature (and the ↑ ↓ of the open feature, as on the PC). Progress's Discuss opens the feature's conversation directly.
- **Progress:** a feature's name on its own line, its status, bar and questions wrapping under it (they ran off the screen).
- **Owner and Hub tables** become stacked rows on the phone, each cell's label above it where the header was (open questions, users, access), the date, kind and person on one small line (activity, build jobs); tabs scroll sideways instead of wrapping; the page no longer scrolls sideways; the page title isn't repeated under the top bar. A person's devices in Hub > Users are one per line (they ran together, on the PC too), and the plan order's "plan" label stays on one line.
- Tests: screens (the lock over the open app keeping Messages; Planning's panes and ▲ ▼), the phone e2e (Dark applies and is kept, and reopening returns to the same page). 65 unit and 5 phone end-to-end tests pass.

### When the hub can't be reached (2027-01-01, app 0.5.2)
Seen on the owner's phone: after it woke, the hub's name didn't resolve for minutes (Tailscale on the phone wasn't connected yet), and the app only kept retrying. Opening the app in that state even showed the PC's "join a hub" setup, as the phone had no hub state before the hub's first answer. Now the phone starts with a hub state: "Connecting to the hub…", then, after a failed try, "Can't reach the hub at <name>. Check that Tailscale is connected on this phone; Huddle keeps trying (again in N s)" with **Try now** (a reload), or "This phone is offline" when the browser knows it is. When the connection drops while the app is open, the same words show as a banner over the app. (A browser's WebSocket doesn't say why it failed, so the words name the usual cause rather than a detected one.) Shipped with the device-list and "plan" label fix. Test: the screen before and after signing in.

## Database
No database. On the phone: the sign-in, the passkey's id and drafts per project in the browser's storage (IndexedDB); on the PC the config gains nothing (the phone is listed from the hub).

## Commits
| Commit | Date | Release | What |
|---|---|---|---|
| [e960cb9](https://github.com/PuyaYavari/huddle_client/commit/e960cb9dd98ba3c7a8239f678251cb48bac6af5d) | 2027-01-01 | 0.5.0 (published 2027-01-01) | The phone app at /m/ and the PC's side of phones |
| [e90041a](https://github.com/PuyaYavari/huddle_hub/commit/e90041ae7e0870182ff42575302338799b5b6fbf) (hub) | 2027-01-01 | | waitingForPc on cards, GET /api/cards |
| [afe0c1d](https://github.com/PuyaYavari/huddle_host/commit/afe0c1d8803bc50758960c4e439bdcf5528161ee) (host) | 2027-01-01 | | PC-waiting counts to the hub; status refresh on question changes |
| [4f1d5b4](https://github.com/PuyaYavari/huddle_client/commit/4f1d5b4551d6707b8c4a9b7f26e79ff682d7c5b9) | 2027-01-01 | 0.5.1 | Phone fixes after trying it: lock keeps the page, Unlock, theme, Planning panes, stacked tables |
| [7795643](https://github.com/PuyaYavari/huddle_client/commit/7795643b9dfd7f32a38ef98b84cd10a4419cf70b) | 2027-01-01 | | Devices one per line; plan labels on one line |
| [404ea81](https://github.com/PuyaYavari/huddle_client/commit/404ea810dab39216cb020c6e3f329ac08db8ff18) | 2027-01-01 | 0.5.2 | Says when the hub can't be reached (Tailscale) |
