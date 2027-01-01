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

## Database
No database changes.

## Open questions
None left.

## Commits
| Commit | Date | Release | What |
|---|---|---|---|
