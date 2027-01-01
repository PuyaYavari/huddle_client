# Mobile

**Status:** Discussing (broken down from product 0005 on 2027-01-01) · **Project:** client (`client/`)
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

## Open questions
- How the shared code is split (what the browser build can't use: Electron IPC, the file system, git) and where drafts are kept on the phone.
- The phone's screens in detail, and what the drawer shows.
- The lock's screen and what happens when the fingerprint fails or isn't set up. (Hub 0002 decision 3: the lock is checked only on the phone; the hub never sees the passkey.)
- Asking for notification permission, and what tapping a notification opens.
- The PC side: the "Add a phone" screen, the phone listed and revocable, the "in use on your phone" screen and the banner.

## Commits
| Commit | Date | Release | What |
|---|---|---|---|
