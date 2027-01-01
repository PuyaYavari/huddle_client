# Projects

**Status:** In progress (Puya; agreed 2027-01-01; broken down from product 0004 on 2027-01-01) · **Project:** client (`client/`)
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
| 1 | **The switcher sits on top of the sidebar; the hub owner gets a Hub section.** The top of the sidebar shows the project's name with ▾; it opens the list of projects with their badges and "All projects" (the picker). The hub owner has a **Hub** section (tabs Projects, Users, Access, Activity) next to the project's sections; a project owner's Owner section stays per project. Dropped: the hub view inside the picker screen | Recommended and chosen (2027-01-01) |
| 2 | **While a host wakes up the app shows the project's shell** with "Starting PuyaCraft…" and a progress line, then fills in; on failure the reason and "Try again" (the hub owner also sees the last log lines). Dropped: waiting on the picker | Recommended and chosen (2027-01-01) |
| 3 | **Switching keeps everything per project:** drafts are stored per project and come back; each project's copy is its own folder, so local changes stay there; the switcher shows a dot for projects with unsent drafts. Nothing is asked. Dropped: a confirm dialog | Recommended and chosen (2027-01-01) |
| 4 | **The config carries over:** the entry for PuyaCraft's host (its address, token and folder) becomes the hub entry (same address and token, hub 0001 decision 6) plus PuyaCraft's folder under its project id; the "place" for new projects defaults to that folder's parent | Follows from hub 0001 decision 6 and product 0004 decisions 12 and 15 |

## Open questions
None.

## Database
The app's config moves from one entry per host to one hub entry (address, token, place) with a folder per project; drafts per project (decisions 3, 4).

## Commits
| Commit | Date | Release | What |
|---|---|---|---|
