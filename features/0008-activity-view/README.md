# Activity view

**Status:** In progress (agreed 2027-01-01, broken down from product 0007 on 2027-01-01) · **Project:** client (`client/`)
**Related:** host 0009 Agent activity, hub 0003 Activity on cards
**Product feature:** [0007 Agent activity](../../../features/0007-agent-activity/README.md)

## Goal
Show people what the agents are doing: always in the status bar, in a details panel, on the feature in Progress and on the project cards.

## Decisions (carried over from product 0007)
| # | Decision | Why |
|---|---|---|
| 1 | **The status bar shows each working agent** in one short line ("Builder: edited Needs.java · mod 0008", "Lead: thinking (3 min since the last step)"), or "Agents idle"; on the phone under the title | Product decisions 2, 3, 8 |
| 2 | **Clicking it opens a details panel** over the current screen (from the right; full screen on the phone): the agents' status, the feature's progress notes, and for owners the recent steps and each run's tokens and cost | Product decisions 1, 2, 7 |
| 3 | **Progress marks the feature being built** ("Building") with its progress notes | Product decision 3 |
| 4 | **Project cards show "Building" or "Lead working"** | Product decision 9 |
| 5 | **Tray notices on the PC** for `built` and `stopped` come from the hub's notify, like the phone's pushes | Product decision 4 |
| 6 | **"Thinking" after 20 seconds without a step**, with the time since the last step, worked out in the app | Product decision 8 |
| 7 | **Build jobs say why they failed**: each job in Owner > Build jobs opens to the last 60 lines of its output (sent with the list, owners only); a failed job shows a one-line reason read from the output (failed unit tests by name, a game test's message, a compile error, a Windows shell error, else Gradle's "What went wrong"). App 0.6.1 | Added 2027-01-01: the owner saw failed jobs on the phone with no reason |
| 8 | **Questions says "Building …" while the builder works and nothing waits for you**, with what it is doing, instead of the Get next question batch button; the button comes back when questions wait | Added 2027-01-01 at the owner's request: an empty batch button during a build looked like nothing was happening |

## Database
No database changes.

## What was built (app 0.6.0)
- `src/renderer/src/screens/Agents.tsx`: `agentLine` / `agentText` ("Builder: edited Needs.java · 0008 offline villager life"; "thinking (3 min since the last step)" after 20 s without a step; "waiting for …"; "paused: …"), `AgentsLine` (the status bar on the PC, a line under the title on the phone; nothing when both agents are idle) and `AgentsPanel` (over the screen, full width on the phone; both agents, the progress notes, and for owners the steps and each run's tokens and cost with the 7-day total). It asks `agents.get` when it opens and again when the status changes.
- Progress: the feature being built (and its product feature) shows **Building**; the feature opens to the builder's status and a link to its notes.
- Project cards show **Building** / **Lead working**, the switcher a small "building" / "lead working".
- `hub.notice`: a Windows notification on the PC (click opens the project), the in-app notice on the phone.
- The session keeps `status.agents`; `agents.get` is one of the requests the window may send.
- Questions while building: `Idle` in `screens/Questions.tsx` (decision 8).
- Build jobs: `screens/jobReason.ts` (`failureReason`) and the expandable jobs in `screens/Owner.tsx` (decision 7).
- Tests: `test/jobReason.test.ts`, `test/screens.test.tsx` "build jobs" and "agent activity" (the line and "thinking", the panel for a developer and an owner, Progress, the card); `e2e/mobile.spec.ts` checks the phone's line and panel fit the screen.

## Open questions
None left.

## Commits
| Commit | Date | Release | What |
|---|---|---|---|
| [fba530c](https://github.com/PuyaYavari/huddle_client/commit/fba530c02e42490d60c2041f0a7bd60bf296914b) | 2027-01-01 | | Status line, agents panel, Building in Progress and on cards, notices; app 0.6.0 |
| [db26837](https://github.com/PuyaYavari/huddle_client/commit/db268376b960bdecab57e3923be5564bc64818ff) | 2027-01-01 | | Build jobs open to their output and say why they failed; app 0.6.1 |
| [f9afdd6](https://github.com/PuyaYavari/huddle_client/commit/f9afdd635457365bf53fd532b21c520b81319431) | 2027-01-01 | | Questions shows what's being built instead of an empty batch button |
