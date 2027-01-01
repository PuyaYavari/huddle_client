# Projects

**Status:** Discussing (broken down from product 0004 on 2027-01-01) · **Project:** client (`client/`)
**Related:** hub 0001 Hub, host 0007 Behind the hub
**Product feature:** [0004 Multi-project hub](../../../features/0004-multi-project-hub/README.md)

## Goal
The desktop app with several projects: it signs in to the hub, lets people pick and switch projects, and gives the hub owner the hub's view.

## Carried over from product 0004
- **Sign-in at the hub** (decisions 3, 13): one token for the hub; the same invite message as today joins the hub.
- **Project picker** (decision 10): cards with the project's name, your role, running or asleep ("opens in a few seconds"), and what waits for you; the last-used project opens straight away; the picker is one click away.
- **One project at a time** (decision 9): the current project at the top of the sidebar with a dropdown to switch; badges there for what waits in other projects (decision 14).
- **The hub owner's view** (decision 11): Projects (add/remove with the folder check and the starter huddle.json, root folder, start/stop, idle time, always on, state, uptime, usage, per-project settings), Users (invite with projects and roles, revoke devices, remove), Access (users × projects grid: none / developer / owner), Activity. A project's owner keeps that project's Owner screen and Planning as today (decision 6).
- **Folders** (decision 12): one place for all projects, each in `<place>\<project>`, cloned the first time it's opened; Settings can move one project's folder; on the hub's computer every project uses its real root folder.
- **The move from 0.3.x** (decisions 15, 22): 0.3.x apps get "update required" from the hub and update themselves; 0.4 signs in with the token carried over from PuyaCraft's host and finds its existing PuyaCraft folder.
- **Testing** (decision 23): e2e against a real in-process hub with two projects.

## Decisions
| # | Decision | Why |
|---|---|---|

## Open questions
- Where the picker and the switcher sit, and what the app shows while a host wakes up.
- The hub owner's view: its own section or inside Owner; the access grid's layout.
- How the existing per-host config (token, folder) carries over to the hub.
- What happens to a project's drafts and the Changes section when switching.

## Database
The app's config moves from one entry per host to the hub's token plus a folder per project. Details to be decided.

## Commits
| Commit | Date | Release | What |
|---|---|---|---|
