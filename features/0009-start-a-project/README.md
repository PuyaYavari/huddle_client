# Start a project

**Status:** Done (2027-01-02: the owner started a real project with it, local only; creating repositories on GitHub is tested against a fake `gh` only, not yet with real ones) · **Project:** client (`client/`)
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

## Decisions (this feature)
| # | Decision | Why |
|---|---|---|
| 8 | **One column: the setup card appears inside the conversation**, as the lead's latest message. Dropped: a panel beside the chat | Recommended and chosen (2027-01-02): the same on the PC and the phone |
| 9 | **"Start a project" is the main button; "Add a project" becomes the secondary "Add an existing project".** Dropped: leaving Add as it is | Recommended and chosen (2027-01-02): the names show the difference |
| 10 | **Away from the hub's computer the folder is typed**, filled in with the suggestion and checked by the hub; Browse shows only on the hub's computer. Dropped: not changeable remotely | Recommended and chosen (2027-01-02): other devices can't see the hub's disk |
| 11 | **Only the hub owner sees a project that is setting up, in the picker with a "Setting up" badge**; opening it continues. Dropped: only on the Hub page | Recommended and chosen (2027-01-02) |

## Screens
**Form** (Hub > Projects > Start a project): the name; the folder, which follows the name until it's edited; a problem is shown under its field; Start, Cancel. Start opens the setup screen.

**Setup screen** (replaces the project's sections until it's ready):
```
Set up Game              [Show the setup] [Cancel]
--------------------------------------------------
Huddle  Tell me about Game: what is it...
                            You  A puzzle game...
Lead    Which platform first?
        [Android (Recommended)] [Both]

+- The setup ------------------------------------+
| Goal: a daily puzzle game                      |
| backend/  API          Kotlin                  |
| app/      Phone app    Flutter                 |
| [x] Create on GitHub  [account v] [private v]  |
|     Game_Root, game_backend, game_app   [Edit] |
| [Create the project]                           |
+------------------------------------------------+
[ Write a message...                      ] [Send]
```
- Only the latest message's quick replies can be pressed; pressing one sends it as a message.
- A replaced card stays in the conversation, folded and without buttons.
- "Create on GitHub" is checked by default when gh is ready, and repositories are private by default. Otherwise it is unchecked and disabled, with the reason.
- While the lead works: "The lead is thinking"; at the usage limit, when it resumes.
- Cancel asks first: "Delete this setup and its discussion?"

**Creating:** the card shows each step as waiting, running, done or failed with its reason. On a failure: Retry, the names to edit, and "Continue local only" while nothing is on GitHub. The last step is "Writing the docs", with "Open anyway" when the lead is stuck. The app can be closed meanwhile; the steps continue.

**Ready:** the project opens normally, with a notice: "Game is ready. Invite people", which opens Hub > Access. The setup conversation stays in Planning.

**Publish to GitHub:** on a local project's card in Hub > Projects: account, visibility and names, then the same steps.

**As built:**
- `screens/StartProject.tsx` holds all of it. The card's "Edit names" opens the folders, the repositories, the account and the visibility; a repository's name follows its folder until it's edited.
- During the creation the project's host is stopped; the app opens the project again by itself when the lead starts on the docs.
- A project being set up makes no copy of the codebase on another PC; the app asks for the place when the project is ready.
- A project in setup has only "Continue the setup" (or "Open") on its card in Hub > Projects; the settings come when it's ready.

## Testing
- Screen tests: the form (name to folder, problems, Browse only on the hub's computer), quick replies, the card (edits, gh not ready, replaced cards), the steps with Retry, the picker's badge, nothing of it for others.
- End to end, on the desktop and the phone: start, discuss with a scripted lead, confirm, ready, against a real hub with a fake gh; and cancelling.
- The real project on the owner's hub (product decision 18).

## Rollout
Host and hub first, then the app (0.7.0) for the PC and the phone. Publishing and restarting the live hub only after asking the owner.

## Open questions
None.

## Database
No database changes (host 0010 and hub 0004 have theirs).

## Commits
| Commit | Date | Release | What |
|---|---|---|---|
| [dbe52dd](https://github.com/PuyaYavari/huddle_client/commit/dbe52dd897fb7e3926f0d4cb64859e73face35d3) | 2027-01-02 | | The form, the setup screen and card, the steps, publishing later; app 0.7.0 |
| [c3e247c](https://github.com/PuyaYavari/huddle_client/commit/c3e247c6484698eaaccf8e88960ef0fa58b94aa1) | 2027-01-02 | | The end-to-end tests keep their host data in a temporary folder |
