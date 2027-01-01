# Start a project

**Status:** Discussing (started 2027-01-02, broken down from product 0008) · **Project:** client (`client/`)
**Related:** host 0010 Project setup discussion, hub 0004 Starting projects
**Product feature:** [0008 Start a project](../../../features/0008-start-a-project/README.md)

## Goal
The "Start a project" button, the setup screen with the lead, and the setup card, on the PC and the phone.

## Decisions (carried over from product 0008)
| # | Decision | Why |
|---|---|---|
| 1 | **"Start a project" next to "Add a project" in Hub > Projects**: the name, and the folder (default place + name, editable) | Product decision 3 |
| 2 | **A project that is setting up opens on the setup screen**: only the conversation, with Cancel | Product decisions 5, 8 |
| 3 | **The setup card**: names, account and private/public editable; a "Create on GitHub" checkbox, disabled with the reason when gh isn't ready; Confirm | Product decisions 6, 14, 19 |
| 4 | **The creation's steps are shown as done or failed, with Retry and "continue local only"** | Product decision 10 |
| 5 | **"Publish to GitHub" on a local project's card** | Product decision 9 |
| 6 | **When it's done, an offer to invite people** | Product decision 12 |
| 7 | **On the PC and the phone, for the hub owner only** | Product decision 11 |

## Open questions
1. The layout of the form, the setup screen and the card, on the PC and the phone.
2. Choosing the folder from the phone or another PC, where Browse can't see the hub's disk.
3. How projects that are setting up look in the picker and the switcher.

## Database
No database changes (host 0010 and hub 0004 have theirs).

## Commits
| Commit | Date | Release | What |
|---|---|---|---|
