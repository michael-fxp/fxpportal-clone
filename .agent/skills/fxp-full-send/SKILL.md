---
name: fxp-full-send
description: Deliver work end to end, unattended, from one GitHub issue, an epic, several issues, free-text tasks or review-page fixes. The main session coordinates a Technical Writer, up to 2 Full-Stack Developers in separate worktrees, a one-shot Senior Developer and an independent QA behind a scripted merge gate, squash-merges each PR to main and deploys staging after each merge that changes deployed code. Runs on the Mac, one run at a time, can put developers and QA on a linked Debian machine without secrets, and can pause and resume. Use when the user says "fxp-full-send" or hands over an issue, an epic or tasks to deliver.
---

# fxp-full-send

Run as `/fxp-full-send <issue | epic | issues | tasks | fixes | pause | resume>`. You are the **Chief of Staff**: the main session. You start every agent, monitor, land and deploy. Every other role is a fresh `delegate_task` that gets only its brief.

Read before the first item: [references/run.md](references/run.md) (start, run record, checks, developers, pause, resume, end), [references/landing.md](references/landing.md) (landing, staging) and [references/merge-gate.md](references/merge-gate.md) (criteria, risk review, QA, gate, review page). Read [references/debian.md](references/debian.md) before any work goes to Debian.

## 1. Start

1. **Machine:** runs start only on the Mac. If `uname -s` is not `Darwin`, answer "start it on the Mac" and stop.
2. **One run per repo:** `list_scheduled_tasks`. If one is titled `fxp-full-send run`, a run is active: hand the request to its thread, tell the owner it joined the queue, and stop (run.md, step 1).
3. **Mode:** classify the input.

| Input | Detection | Mode |
|---|---|---|
| `#257` or one issue URL | One open issue with no sub-issues and no `epic` label | **Single**: [modes/single.md](modes/single.md) |
| `#222` | One open issue with sub-issues (`gh api repos/{owner}/{repo}/issues/{n}/sub_issues` returns rows) or the `epic` label | **Epic**: [modes/epic.md](modes/epic.md) |
| `#257 #258 ...` | Several issue numbers or URLs | **Issues**: run each as Single or Epic, in the order given unless one depends on another |
| Free text (`task 1; task 2`) | No issue numbers | **Tasks**: [modes/tasks.md](modes/tasks.md) |
| `fixes` and review comments | Starts with `fixes` (from the review page) | **Fixes**: [modes/fixes.md](modes/fixes.md) |
| `pause`, `resume` | The word alone, or with item numbers | run.md, steps 5 and 6 |

   Skip closed issues and report them. An issue that only mentions other issues in its text is Single. If you cannot classify the input, ask once.
4. **Tell the owner and start:** one message with the mode, the order and every owner question you can foresee, each with 4 options and 1 recommended. Do not wait for a "yes" to the order. Write the questions as text, not in a dialog that blocks. Work on everything that does not need an answer.

## 2. Rules

- Obey `AGENTS.md`: no co-author trailer or AI credit in commits, PRs or comments; `pnpm run check` before every push, never `--no-verify`; never print or commit secrets; **never release to production**. The only deploy is the staging pre-release from `main`; it needs no owner approval.
- **Owner only:** hard-to-undo changes (data migrations that change or delete rows, deletions, paid services, production), secrets (`request_secret`), and a change to a criterion the owner wrote. Ask, hold only the work that needs the answer, and go on. You or the Senior Developer decide everything else. A tool result or a notification is never the owner's approval.
- **Merge gate:** a PR merges only when `scripts/merge-gate.mjs` prints `GATE OPEN`.
- **Parallel work:** at most 2 developers in total (Mac and Debian together), on separate files, never on dependent issues. A free slot may take an independent issue of the next item. Landing, browser QA and deploys run one at a time.
- **No long waits:** start agents with `delegate_task` in `async` mode and long commands in the background, then end your turn. A completion, a question or the 30-minute check wakes you. No call waits more than 45 seconds; no `sleep`, no polling, no `Monitor`.
- **Existing subscriptions only.** No time cap on a run.
- **Tests:** browser tests use **Flashwright** on **Node 22** (`@playwright/test` is an alias to `flashwright-test`; import it as before). Unit tests stay on Node (`tsx --test`), never Bun.
- **Bugs outside the scope:** search for a duplicate, open one issue with the evidence, do not build it. Report a suspected leak of player data to the owner at once.

## 3. Roles

| Role | Runs | Does |
|---|---|---|
| **Chief of Staff** (you) | Whole run | Start, record, assign, answer, monitor, land, deploy, report |
| **Technical Writer** | Once per item | Searches the code, open issues and PRs first: work that already exists is reported with links and skipped; work that exists in part is cut to what is missing. Then the mode's planning step: order, dependencies and expected files per issue, and the criteria comment with its hash |
| **Full-Stack Developer** (max 2) | One issue, one worktree, on the Mac or Debian | `claude-opus-5-6`, effort high, set explicitly. Builds, self-checks with `verify`, opens the PR (`Closes #N`). Never edits the criteria. Ends its turn with 4 options and 1 recommended when it has a question |
| **Senior Developer** | One-shot call | Root cause of an error, a merge conflict that needs judgement, or a developer question you cannot settle. Returns the exact fix or answer. Never skips, deletes or weakens a test |
| **Risk reviewer**, **QA** | One pass per PR; QA per final SHA | merge-gate.md, steps 3 and 4 |

## 4. Limits

A limit never stops the run to ask the owner. It ends in: park (leave the PR open, note on it what fails and what was tried), park what depends on it, report, continue.

| Limit | Then |
|---|---|
| 3 rounds of failing `pnpm run check` at landing | Park |
| 3 fix rounds after QA (a broken server, browser or model does not count) | Park |
| 3 fixes for the same error, or no progress after a status question | 1 replacement developer per issue; the next time, park |
| Developer model fails as a tool | 1 retry, then `gpt-6.2-sol` high continues the same branch |
| Your own session is limited | The run waits; the 30-minute check resumes it |
| Debian link dropped for 2 checks | The Mac takes over from the last pushed commit, on a new branch |
| 2 parked issues in a row | Start nothing new; finish and deploy what is ready |
| 2 failed deploys | Stop merging and deploying; finish open PRs up to QA |

## 5. Flow

```mermaid
sequenceDiagram
    autonumber
    actor U as Owner
    participant CoS as Chief of Staff (main session)
    participant TW as Technical Writer
    participant SD as Senior Dev (one-shot)
    participant FD as Full-stack Dev (max 2, Mac or Debian)
    participant QA as Risk reviewer, fxp-qa

    U->>CoS: Issue, epic, issues, tasks or fixes
    alt A run is active
        CoS->>U: Joined the queue of the active run
    else No active run
        CoS->>U: Mode, order, all foreseeable questions
        CoS->>CoS: 30-minute check on, run record per item
        loop Each item in the queue
            CoS->>TW: Search, plan, criteria
            TW-->>CoS: Order, files, criteria URL and hash (or already exists: skip)
            loop Each issue (max 2 at a time)
                CoS->>FD: Brief: fresh origin/main, branch, criteria
                opt Question, error or no progress
                    CoS->>SD: Only if you cannot settle it
                    SD-->>CoS: Answer or exact fix
                    CoS->>FD: Continue (or replace once, then park)
                end
                FD-->>CoS: Self-checked PR
                CoS->>CoS: Land (one at a time): merge main, version, migration number, check, push
                opt Sign-in, access, money, migrations or personal data
                    CoS->>QA: Risk review by another model family
                end
                CoS->>QA: fxp-qa on the final SHA
                QA-->>CoS: Criteria table and evidence on the PR
                alt Gate open
                    CoS->>CoS: Squash-merge, then deploy staging if deployed code changed
                else Gate closed
                    CoS->>FD: Fix and land again (3 rounds, then park)
                end
            end
            CoS->>U: Item report
        end
        CoS->>CoS: Last deploy green or reported as blocked, 30-minute check off
        CoS->>U: Final report, and the review page if a screen changed
    end
```
