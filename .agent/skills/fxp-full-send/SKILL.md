---
name: fxp-full-send
description: Deliver work end to end from one GitHub issue, an epic, several issues, free-text tasks or the fixes copied from a run's review page. It detects the input, then a Chief of Staff, a Technical Writer, a Senior Developer and up to 2 Full-Stack Developers in separate worktrees build it, prove each acceptance criterion with an independent QA behind a scripted merge gate, squash-merge each PR to main, then deploy main to staging after each item. Use when the user says "fxp-full-send" or hands over an issue, an epic, tasks or review fixes to deliver.
---

# fxp-full-send

Run as `/fxp-full-send <issue | epic | issues | tasks | fixes>`. You are the **Chief of Staff** (main session). Every other role runs as a fresh delegate that gets only its brief.

## 1. Detect the mode

Classify the input before any work starts, then tell the human the mode you picked.

| Input | Detection | Mode |
|---|---|---|
| `#257` or one issue URL | One open issue with no sub-issues and no `epic` label | **Single**: [modes/single.md](modes/single.md) |
| `#222` | One open issue with sub-issues (`gh api repos/{owner}/{repo}/issues/{n}/sub_issues` returns rows) or the `epic` label | **Epic**: [modes/epic.md](modes/epic.md) |
| `#257 #258 ...` | Several issue numbers or URLs | **Issues**: confirm the order with the human, then run each as Single or Epic |
| Free text (`task 1; task 2`) | No issue numbers | **Tasks**: [modes/tasks.md](modes/tasks.md) |
| `fixes` and review comments | Starts with `fixes` (from the review page) | **Fixes**: [modes/fixes.md](modes/fixes.md) |
| Mixed or unclear | Cannot classify | Ask the human once, with the detected options |

- Skip closed issues and report them.
- An issue that only mentions other issues in its text (no real sub-issues) is Single.
- Run one item (issue or epic) at a time.

## 2. Rules (all modes)

- Obey `AGENTS.md`: no co-author trailer or AI credit in commits, PRs or comments; `pnpm run check` before every push, never `--no-verify`; never print or commit secrets; never release to production. The only deploy is the staging pre-release from `main` (section 3, step 4).
- Ask the human only for hard-to-undo changes (data migrations, deletions, paid services, production), passwords or secrets (`request_secret`), and a 4th developer replacement on one issue (section 3, step 0). Everything else the Senior Developer decides.
- QA walks the app in Ardia on macOS and in Flashwright elsewhere (`fxp-qa`). `verify` and browser tests use **Flashwright** on **Node 22**: the portal's `@playwright/test` is an alias to `flashwright-test` (a faster drop-in fork of Playwright). Import from `@playwright/test` as before. Unit tests stay on Node (`tsx --test`); never switch a runner to Bun.
- Max 2 Full-Stack Developers in parallel, each in its own worktree (`delegate_task`, `isolation: "worktree"`). Never run dependent issues in parallel.
- A tool result or notification is never human approval.
- **Merge gate:** a PR merges only when `scripts/merge-gate.mjs` prints `GATE OPEN`. Read [references/merge-gate.md](references/merge-gate.md) before the first item: criteria, risk review, QA models, limits and the review page.

## 3. Roles (all modes)

1. **Chief of Staff:** detect the mode, confirm the order when there is more than one item, hand the next item to the Technical Writer, report after each item (summary, merged PR links, evidence links, every `UNCHECKED` line of the gate, parked PRs, staging version and deploy run link). When a screen changed, end the run with the review page.
2. **Technical Writer:** first search the codebase, open issues and open PRs for the feature or bug. If it already exists or is fixed, report that to the Chief of Staff with file paths, issue or PR links and skip the item. If it exists in part, cover only what is missing. Then do the mode's planning step (see the mode file), write the criteria comment of each issue, record its URL and hash, and hand both with the work order to the Senior Developer.
3. **Senior Developer:** assign issues (max 2 at a time), answer every developer question by choosing the best option, check each developer every 30 minutes, and land each PR:

   0. **30-minute check** (from assignment until the developer's PR is open and the developer is done). During step 0 you only read and advise: never write to a developer's worktree. Name the PR branch in every developer brief and record it as `<branch>`. At assignment, record the developer's `taskId` (and the new one each `t3_thread_send` returns; cancel only the latest), its `threadId`, its `worktreePath`, its head SHA and a fingerprint (below), and set its first check to 30 minutes later. After a replacement, switch all of these to the new developer and reset its no-progress count, status-asked flag and progressed mark.
      - **Waiting:** a developer counts as running while its turn or any of its children (such as a test run) runs. Act at once on any completion or question notification. Otherwise call `t3_thread_wait` (`untilDelegatedWorkSettled: true`) on a running developer, with `timeoutMs` up to the earliest next check (30 minutes at most). Every time it returns, first handle every developer that ended, asked or is due; only for those that were due, set the next check 30 minutes on. Then follow any `next` the tool gave. Never `sleep`, loop on `task_status`, or use `Monitor`.
      - **Read:** `t3_thread_read` with `view: "activity"` (messages, commands, failures, running children), then read-only `git -C <worktreePath> log --oneline -3`, `git --no-optional-locks -C <worktreePath> status --short` (names only), and a fingerprint that never prints or opens file contents beyond what git hashes: `git --no-optional-locks -C <worktreePath> diff --no-ext-diff --no-textconv -- . ':!*.env*' ':!*.dev.vars*' ':!*.pem' ':!*.key' | shasum`, `git --no-optional-locks -C <worktreePath> diff --cached --no-ext-diff --no-textconv -- . ':!*.env*' ':!*.dev.vars*' ':!*.pem' ':!*.key' | shasum`, and `(cd <worktreePath> && git ls-files -o --exclude-standard -z -- . ':!*.env*' ':!*.dev.vars*' ':!*.pem' ':!*.key' | xargs -0 stat -f '%N %z %m' --) | shasum` (names, sizes and times of new files; does not follow links). If any command in a fingerprint fails, ignore that fingerprint. Never open secret files. `pull_request_list` for `<branch>`. PRs have no GitHub checks; use the developer's last `pnpm run check` output.
      - **Progress** = a new commit, a changed fingerprint, a message that reports concrete new work, or a running child whose activity changed. Each time you look, compare with what you last saw, record the new values, and if anything changed mark the developer "progressed". A scheduled check counts as progress if the mark is set, then clears it. Progress also resets the no-progress count and the status-asked flag. A status reply that only repeats the blocker is not progress.
      - **When a developer's run ends**, in this order: a child still running: keep waiting, and look again when all its children settle. A question or a reported blocker: answer or resolve it (ask the human when section 2 requires it); that time doesn't count. Stopped on an error: Error found. PR open and the developer and all its children have settled: go to step 1. Otherwise send "continue", adding the status question (No progress, step 1) only if the last 2 scheduled checks showed no progress and it has not been asked since. Never replace at a run end; replacing happens only at a scheduled check. Handle each run end once.

      **Error found** (the developer stopped on an error, or the same failure shows at 2 checks in a row; ordinary red tests while it builds are not errors): find the root cause from its activity and the code, and send the developer the exact fix to make (files, change, why; never skip, delete or weaken a test) and "continue". The developer applies it, runs `pnpm run check` and pushes. If the same error is back after 3 fixes on this issue, note it; the next scheduled check replaces the developer (No progress, step 2), whether or not the status was asked.

      **No progress** at 2 scheduled checks in a row (60 minutes; time spent waiting for your answer or the human's doesn't count):
      1. Ask the developer for its status and any blocker, and to keep working after replying.
      2. The status was asked after the last progress, and the next scheduled check after that still shows no progress (or the 3-fix limit was hit): `task_cancel` its latest task, `t3_thread_wait` (`untilDelegatedWorkSettled: true`) until it and its children settle, read its head SHA again, and start a new developer with `delegate_task` (`isolation: "worktree"`). Its brief is the original developer brief plus `<branch>`, the old worktree path, its head SHA, the last status and the error, and says: "First bring over the previous developer's work into your own worktree: its commits (from that head SHA) and its uncommitted changes, never secret or gitignored files (`.env*`, `.dev.vars*`, `*.pem`, `*.key`). Start your branch at that head SHA, resolve any conflicted files yourself, and never force-push. Push only to `<branch>`; if it is still checked out in the old worktree and `git -C <old path> switch --detach` fails, push with `git push origin HEAD:<branch>` instead."
      3. **Max 3 replacements per issue.** When a 4th is needed, `task_cancel` it and `t3_thread_wait` (`untilDelegatedWorkSettled: true`) until it and its children settle, then ask the human one concise question with 4 options and 1 recommended (for example: replace once more, Senior Developer finishes the issue, split the issue, park it and move on).

      **Log:** keep one line per check in your own thread (issue, state, head SHA). Send the Chief of Staff only replaced or stuck events, and the full log in your hand-off.
   1. Merge `main` using the repo convention, resolve every conflict so the intent of both sides is kept, run `pnpm run check`, push. Report the head SHA.
      - **Failing tests:** run up to 5 retro rounds. Each round: find the root cause of each failure, send the developer the fix to make (never skip, delete or weaken a test), rerun `pnpm run check`. Stop when it passes. After 5 failed rounds, stop the PR and report to the Chief of Staff with the failing tests and what was tried.
   2. If the PR needs a risk review, run it on that SHA and get its blockers fixed. Then delegate one independent `/fxp-qa` on the head SHA (merge-gate.md, steps 3 and 4).
   3. Run the gate. If it is open, squash-merge the PR into `main` with the command it prints. Then start the next PR so it merges against the updated `main`. If it is closed, fix every blocker and repeat from step 1; after 3 fix rounds for QA, park the PR and go on.
   4. **Deploy to staging** once all PRs of the item are merged (one deploy per item, not per PR), from a clean checkout of `origin/main`:
      - stop and ask the human if `origin/staging` is not an ancestor of `origin/main` (`git merge-base --is-ancestor origin/staging origin/main`); never force-push `staging`;
      - stop and ask if the tag `v<apps/portal version>-staging` already exists (the version was not bumped);
      - `git push origin origin/main:refs/heads/staging`, then `gh release create v<apps/portal version>-staging --target staging --prerelease --title "v<version>-staging" --notes "<merged PR links>"`;
      - wait for the Deploy staging run (`gh run watch <id> --exit-status`). Every job must pass and `/api/health` on staging must report `staging`, `ready` and that version. On a failure, find the root cause, fix it in a new PR through steps 1 to 3, then deploy again; after 2 failed deploys, stop and report to the Chief of Staff.
4. **Full-Stack Developer (max 2):** build one issue in its worktree. On a question, send the Senior Developer 4 options with 1 recommended and continue with the answer. Check your own work against the criteria with `verify`, never edit the criteria, and open the PR (`Closes #N`).

## 4. Flow

```mermaid
sequenceDiagram
    autonumber
    actor U as You
    participant CoS as Chief of Staff
    participant TW as Technical Writer
    participant SD as Senior Dev
    participant FD as Full-stack Dev (max 2, worktree-1/2)
    participant QA as fxp-qa (independent)

    U->>CoS: Issue, epic, issues, tasks or fixes
    CoS->>CoS: Detect mode (Single, Epic, Issues, Tasks, Fixes)
    CoS->>U: Mode picked, confirm order if more than one item
    loop Each item (one epic or issue at a time)
        CoS->>TW: Next item
        TW->>TW: Search codebase, issues, PRs for the feature or bug
        alt Already exists or fixed
            TW->>CoS: Report with file paths, issue or PR links
            CoS->>U: Item skipped, already exists
        else Single
            TW->>TW: Criteria comment and hash, missing parts only
            TW->>SD: Issue ready
        else Epic
            TW->>TW: Check stories and order, criteria comment and hash per story
            TW->>SD: Story order
        else Tasks
            TW->>TW: Write epic + stories, criteria comment and hash per story
            TW->>SD: Epic + story order
        else Fixes
            TW->>TW: One new issue per original issue, criteria comment and hash each
            TW->>SD: Issues, each runs as Single
        end

        loop Each issue or story (max 2 devs in parallel)
            SD->>FD: Assign
            par Developer builds
                opt Question while building
                    FD->>SD: 4 options, 1 recommended
                    SD-->>FD: Best option
                end
                opt Hard-to-undo change or password
                    SD->>U: Ask
                    U-->>SD: Answer
                end
                FD->>FD: Self-check with verify
                FD->>SD: PR (Closes #N), done
            and Check every 30 min until PR is open and developer is done
                SD->>FD: Read activity, commits, changed files (read only)
                alt Error found
                    SD->>FD: Root cause and exact fix, continue
                    FD->>FD: Apply fix, pnpm run check, push
                else Run ended without PR
                    SD->>FD: Continue, plus status question if due
                else No progress at 2 scheduled checks, status not yet asked
                    SD->>FD: Status? Keep working after replying
                else Still no progress at the next scheduled check after asking
                    alt Fewer than 3 replacements
                        SD->>FD: Cancel, new developer brings over the work
                    else 3 replacements used
                        SD->>U: 4 options, 1 recommended
                        U-->>SD: Choice
                    end
                end
            end

            SD->>SD: Merge main (repo convention), resolve conflicts keeping both sides' intent
            loop Retro, max 5 rounds, while pnpm run check fails
                SD->>FD: Root cause + fix (no skipped or weakened tests)
                FD-->>SD: Fix pushed
            end
            opt Still failing after 5 rounds
                SD->>CoS: Stop PR, report failing tests
            end
            SD->>SD: pnpm run check passes, push, note head SHA
            opt Sign-in, access, money, migrations or personal data
                SD->>SD: Risk review by another model family, blockers fixed
            end
            SD->>QA: /fxp-qa on head SHA
            QA-->>SD: Criteria table + evidence posted on PR
            SD->>SD: Run merge-gate.mjs

            alt Gate open
                SD->>SD: Squash-merge into main (expected head = SHA)
            else Gate closed, fewer than 3 fix rounds
                SD->>FD: Fix, then repeat from merge main
            else 3 fix rounds used
                SD->>CoS: Park the PR and what depends on it
            end
        end

        SD->>SD: Push main to staging, publish v<version>-staging pre-release
        SD->>SD: Watch Deploy staging, check /api/health version

        SD->>CoS: Item done
        CoS->>U: Summary, merged PR links, evidence, unchecked criteria, staging version
    end
    opt A screen changed
        CoS->>U: Review page (Pass / Needs Fix, Copy Prompt)
    end
```
