# Projects

**Status:** Done (2027-01-01, confirmed by the owner; agreed 2027-01-01; broken down from product 0004 on 2027-01-01) · **Project:** client (`client/`)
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
- **The move from 0.3.x** (decisions 15, 22): 0.3.x apps get "update required" from the hub and update themselves; 0.4 signs in with the token carried over from the first project's host and finds its existing the first project folder.
- **Testing** (decision 23): e2e against a real in-process hub with two projects.

## Decisions
| # | Decision | Why |
|---|---|---|
| 1 | **The switcher sits on top of the sidebar; the hub owner gets a Hub section.** The top of the sidebar shows the project's name with ▾; it opens the list of projects with their badges and "All projects" (the picker). The hub owner has a **Hub** section (tabs Projects, Users, Access, Activity) next to the project's sections; a project owner's Owner section stays per project. Dropped: the hub view inside the picker screen | Recommended and chosen (2027-01-01) |
| 2 | **While a host wakes up the app shows the project's shell** with "Starting the first project…" and a progress line, then fills in; on failure the reason and "Try again" (the hub owner also sees the last log lines). Dropped: waiting on the picker | Recommended and chosen (2027-01-01) |
| 3 | **Switching keeps everything per project:** drafts are stored per project and come back; each project's copy is its own folder, so local changes stay there; the switcher shows a dot for projects with unsent drafts. Nothing is asked. Dropped: a confirm dialog | Recommended and chosen (2027-01-01) |
| 4 | **The config carries over:** the entry for the first project's host (its address, token and folder) becomes the hub entry (same address and token, hub 0001 decision 6) plus the first project's folder under its project id; the "place" for new projects defaults to that folder's parent | Follows from hub 0001 decision 6 and product 0004 decisions 12 and 15 |

## Built (2027-01-01, app 0.4.0)
- **Core:** `HubConnection` (`src/core/hub.ts`) signs in with hello (token) or join (invite), reconnects, rejects error replies with their code, and stops on any refusal. `Connection` takes upgrade headers and reports the HTTP status of a refused upgrade. The config keeps one `HubEntry` (address, token, name, place, a folder per project, the last project); `loadHub()` turns a 0.3.x host entry into it (same address and token, the old folder as `legacyDir`, its parent as the place). `gitUrlFor` keeps the `/p/<id>` prefix; `moveOrigin` repoints an existing copy's origin at the project's path.
- **Service:** on the hub's welcome it saves the entry, carries over a 0.3.x copy (the legacy folder, drafts and recommendations files go to the project whose codebase name matches, and its origin is moved), then opens the last project or shows the picker. Opening a project asks the hub (`hub.open`), shows "Starting…" while the host wakes, then connects to `/p/<id>/ws`. Access removed → back to the picker with "You no longer have access to X."; a host stopping → the starting screen with "X was stopped" and Try again; 401/403/404 on the upgrade → the picker with a notice; "version_mismatch" → the update-required screen with the hub as the update source; a bad or revoked token → setup.
- **Window:** the picker (cards: name, role, running/asleep, waiting count, draft dot), the switcher on top of the sidebar (role=menu, "All projects"), the starting screen (progress line; on failure the reason, the log for the hub owner, Try again), the Hub section for the hub owner (Projects: add with the starter huddle.json editor, idle minutes, always on, model, effort, builder, start/stop, remove; Users: invite with a role per project, sign out, remove; Access: a select per person and project; Activity). Settings has "Sign out of the hub"; the status bar works without an open project.
- **Tests:** `test/service.test.ts` (a real hub with in-process hosts: join → picker → open → folder in the place → switch → last project; carry-over from 0.3.x; access removed; a failed start then Try again); screens tests for the picker, switcher, starting screen, the new-app banner and the Hub section; e2e against a real hub with two projects (a developer's join through the picker, the owner's Hub section and switching). 58 unit and 2 e2e tests pass.

- **Migration dry run (2027-01-01)** on copies: the first project's host data adopted into a test hub (port 7520, no lead); a 0.3.3 hello is refused with 'update required' and `/app/latest.yml` serves 0.4.0 to the old token (401 to a wrong one); the packaged 0.4.0 with a copy of the owner's config signs in with the carried-over token, moves the drafts and opens the first project straight away with its 5 waiting questions. Found and fixed there: the carried-over project now becomes the last project, so it opens without the picker.

### Differences from the documents
- **The Owner section's Invites and Developers tabs moved to the Hub section**: people and invites belong to the hub now (hub 0001 decisions 6-7), so a project's Owner section keeps its other tabs.
- **Test-only `InProcessProject` in the hub** (`hub/src/inprocess.ts`) runs a project's host inside the test process, so the app's service and e2e tests can use a real hub without forking hosts; the hub gained two test hooks (`processFactory`, `isLocal`).
- **The e2e closes the app with a 15 s guard**: twice a full run hung in `app.close()` after every step had passed (not reproduced in the runs since); the guard logs it and kills the app so the run ends.

## Open questions
None.

## Database
The app's config moves from one entry per host to one hub entry (address, token, place) with a folder per project; drafts per project (decisions 3, 4).

## Commits
| Commit | Date | Release | What |
|---|---|---|---|
| [55a7081](https://github.com/PuyaYavari/huddle_client/commit/55a7081e4215dfc6e54599a02e481a4722e92858) | 2027-01-01 | | Projects through the hub: sign-in, picker, switcher, starting, Hub section, carry-over; app 0.4.0 |
| [725f559](https://github.com/PuyaYavari/huddle_client/commit/725f559f3bc1f656a284d37bd46cfcddb28ca89d) | 2027-01-01 | | The carried-over project opens straight away (found in the migration dry run) |
