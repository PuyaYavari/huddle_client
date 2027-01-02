# Huddle client features

One folder per feature, numbered in the order the features were started, like a git history: `NNNN-<feature>/`. A feature takes the next number when its folder is created, i.e. when its discussion starts (see "Development process" in the root `CLAUDE.md`); numbers never change. Each `README.md` records what the feature does, the requirements, every decision with its reason, dropped alternatives, scenarios, flows, risks, future plans, a `## Database` section, and the commits that changed it. Other documents about a feature go in its folder.

| # | Feature | Status | Started | Summary |
|---|---|---|---|---|
| 0001 | [Connection and identity](0001-connection-and-identity/README.md) | Done | 2026-12-29 | Connecting to a host over Tailscale with an invite token, and showing the host’s state. |
| 0002 | [Question UI](0002-question-ui/README.md) | Done | 2026-12-29 | The terminal UI for batches. |
| 0003 | [Command runner](0003-command-runner/README.md) | Done | 2026-12-29 | Running the host’s commands with the developer’s approval. |
| 0004 | [Desktop app](0004-desktop-app/README.md) | Done | 2026-12-29 | The Electron app replacing the terminal client. |
| 0005 | [Progress and planning](0005-progress-and-planning/README.md) | Done | 2026-12-30 | Progress and Planning sections; the owner’s open questions by feature. |
| 0006 | [Projects](0006-projects/README.md) | Done | 2027-01-01 | Sign-in at the hub, the project picker and switcher, the hub owner's view. |
| 0007 | [Mobile](0007-mobile/README.md) | Done | 2027-01-01 | The phone's web app from the same components; the PC app's side of phones. |
| 0008 | [Activity view](0008-activity-view/README.md) | In progress | 2027-01-01 | The agents' status in the status bar, a details panel, Progress and the project cards. |
| 0009 | [Start a project](0009-start-a-project/README.md) | In progress | 2027-01-02 | The button and form, the setup screen and card, the creation steps, publishing later. |

Product-wide decisions: `../../CLAUDE.md`. Product features: `../../features/`.
