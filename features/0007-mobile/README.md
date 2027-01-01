# Mobile

**Status:** In progress (Puya; agreed 2027-01-01; broken down from product 0005 on 2027-01-01) · **Project:** client (`client/`)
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
- **Testing** (decision 21): Playwright in a phone-sized Chromium against a real hub (pairing, the lock with a virtual authenticator, batches, waiting for the PC, switching devices, the Hub section); trying it on Puya's Android phone before Done.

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
| 8 | **The PC app's side:** Settings > Phone with "Add a phone" (the QR, the code as text, a 10-minute countdown) and the paired phone with Remove (revokes it alone); an "In use on your phone" screen with "Use here" filling the window while the phone is connected (the tray shows it too), **which also lists what waits for the PC**; a banner "N things waited for your PC" with links when the PC takes over; Hub > Users lists each person's PC and phone, and the hub owner can revoke either | Recommended and chosen (2027-01-01); Puya added that the "in use" screen tells what waits for the PC |

## Open questions
None.

## Database
No database. On the phone: the sign-in, the passkey's id and drafts per project in the browser's storage (IndexedDB); on the PC the config gains nothing (the phone is listed from the hub).

## Commits
| Commit | Date | Release | What |
|---|---|---|---|
