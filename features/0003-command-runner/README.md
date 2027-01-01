# Command runner (client)

**Status:** Done (2026-12-29; agreed 2026-12-30; started 2026-12-29) · discussed together with host 0004 Git, builds and commands; the shared decisions are kept there · **Project:** client (`client/`)
**Related:** host 0004 Git, builds and commands
**Product feature:** [0001 Core design](../../../features/0001-core-design/README.md)

## Goal
Running the host’s commands with the developer’s approval.

## Requirements and design
Carried over from product feature 0001 (decision numbers refer to it):
- Show each command; the developer approves or declines; kinds of command can be marked always allowed (decision 6).
- Fetch the exact commit from the host (read-only, never from GitHub with write access, no push command) and run the project's run command (decisions 19, 20).
- Send back exit code, trimmed output, logs, screenshots (decision 5).
- Never commits or pushes the codebase (decision 18). The developer may change the local copy to try things, and send it as a **recommended code change** (diff against the fetched commit + a note, text files only with a size limit) (product decision 28; host 0003 decision 6).

## API
The command messages of host 0004 (protocol 1.4): receives `command`, `command.cancel` and `recommendation.outcome`; sends `command.decision`, `command.output` (fire and forget, every 300 ms), `command.report`, `command.file` (one per file, acknowledged), `command.result` and `recommendation`.

## Decisions
| # | Decision | Why |
|---|---|---|
| – | Shared decisions are in [host 0004](../../../host/features/0004-git-builds-and-commands/README.md#decisions) | Decided together |

## Database
No host store of its own. Keeps its clone per codebase (host 0004 decision 2) and its allow-list (command name + the allowed text, decision 8) in its config folder.

## Open questions
None (discussed together with host 0004).

## Testing
See host 0004 Testing (the same tests cover both sides); plus component tests of the approval prompt and the Report box.

## Implementation notes
Built 2026-12-29, with host 0004.
- **`workspace.ts` (`GitWorkspace`):** the clone lives in `<config>/clones/<host>` (or `HUDDLE_CLONES`). It's cloned from `http://<host>/git/root` with the token passed as an `http.extraHeader` on each git command, never stored in a remote URL. Before each command it stashes local changes in the codebase and in each submodule (nothing on a fresh clone), fetches the exact commit, checks it out detached, points the submodules at the host (`/git/root/<path>`) and updates them. Commands run with the shell in the clone (or its `cwd`) and are cancelled by killing the process tree. Declared files are sent if under 10 MB (a folder sends its newest 20). `diff()` builds the local changes against HEAD with a temporary index, so new files count without touching the real index; submodule paths are prefixed (`a/mod/...`) and binary files are listed and left out.
- **`allowlist.ts`:** `<config>/allowed.json`, host → command name → the allowed text. A named command whose text changed asks again and shows what was allowed before.
- **`Session`:** `commands` state (asking, preparing, running, sending, done; last 12 lines of output). `decideCommand`, `reportCommand`, `stopCommand`, `dismissCommand` and `recommend`. A result that can't be sent while offline is kept and sent after the next sign-in. Without a workspace, commands are declined.
- **UI:**
  - `CommandScreen.tsx`: the command, its folder, commit, why and the files it sends; [1] once, [2] always (named commands only), [3] decline with an optional reason. While running: the output, [r] report, [x] stop. When done: [Enter] close.
  - Idle screen: [s] suggests the local changes as a recommended change.
  - Commands show before collisions and batches; approvals come first.
- **Tests:** `commands.test.tsx` (6): once / always / changed text / one-off, decline, stash notice and host cancel, result kept while offline, recommend and outcome, and the screen.

## The folder of the copy (added 2026-12-29, host 0004 decision 9)
- `src/config.ts`: `HostEntry.dir` (the chosen folder), `setHostDir`.
- `src/workspace.ts`: `unusableDir(dir, address)` (missing, empty, or a clone whose `origin` is this host's git URL; anything else gets a reason); `prepare` checks it first, so it never deletes a folder with files.
- `src/cli.ts`: `join ... --dir <folder>` (checked before connecting, stored on welcome), `huddle dir [host] <folder>`, `huddle hosts` shows each folder; the join notice says where the copy goes.
- `test/dir.test.ts` (5 tests). Client tests 35/35.

## Live try (2026-12-29)
The developer's first real try, from their own Windows PC over Tailscale (their machine on their own Tailscale account, the owner's PC shared with them). The host ran on the first project with `--lead-console`; `cmd the developer run-game` was sent twice.
- Command 1: approved once, their client cloned the first project and the `mod` submodule from the host, ran `gradlew runClient`; it failed in seconds ("Gradle requires JVM 17 or later ... configured to use JVM 8"): their machine only had Java 8. The failure and output came back as they should. He installed JDK 21 and restarted the client (it passes its environment to commands).
- Command 2: approved once; built and started Minecraft with the first project (version 26.3-0.1.0) loaded, created a world; they closed it; exit 0 after 1 min 6 s, output and `run/logs/latest.log` (14 KB) back on the host.
- Also the first join from a second computer (the plan item from host 0001 / client 0001).
- Setup snags on their side, none in Huddle: npm not on PATH after installing Node (added `C:\Program Files\nodejs` to their user PATH), Tailscale on a separate account (fixed by sharing the owner's machine), Java 8.

The owner confirmed it and marked the feature Done (2026-12-29).

## Commits
| Commit | Date | Release | Change |
|---|---|---|---|
| [7739e91](https://github.com/PuyaYavari/huddle_client/commit/7739e91fb813921aec5aba055c66849e004b4ff2) | 2026-12-29 | – | Built: own clone from the host, command screen, allow-list, recommended changes, tests |
| host [aafe981](https://github.com/PuyaYavari/huddle_host/commit/aafe9819b4e4b6554fada2fe72ec74dfd1d4f9ed) | 2026-12-29 | – | Host side (host 0004) |
| [da9e066](https://github.com/PuyaYavari/huddle_client/commit/da9e0666f527142adfc50897ba264ff25a1b09d6) | 2026-12-29 | – | Done: the developer's live try from their own PC |
| [035c42e](https://github.com/PuyaYavari/huddle_client/commit/035c42e0dd3fcc61c028467c72921ee0ee87725c) | 2026-12-29 | – | Chosen folder for the copy (join --dir, huddle dir), safety check |
