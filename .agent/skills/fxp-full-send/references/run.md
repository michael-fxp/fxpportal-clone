# Run

## 1. Start or join

The run's lock is one scheduled check on the Mac with the fixed title `fxp-full-send run`.

- **A check with that title exists:** a run is active. Take its thread, send the request there with `t3_thread_send` (`mode: "auto"`): "Add to the queue: `<input>`". Tell the owner, with that thread's link, and stop. The active run puts the request at the end of its queue, asks its questions once, and adds the items to the check's prompt.
- **None exists:** create it with `schedule_task`: that title, `{type: "interval", everyMs: 1800000}`, `bindToCurrentThread: true`, and this prompt: "30-minute check of the fxp-full-send run. Items in order: `<#a, #b>`. Read their run records, then do run.md, step 3." Then list again. If two checks have the title, the one created last deletes its own and joins the other run.

There is one check per run, never one per developer.

## 2. Run record

One comment per item, on the item's issue (Tasks mode: on the epic). Create it when the item enters the queue and **edit it in place** (`gh api -X PATCH repos/{owner}/{repo}/issues/comments/<id> -F body=@<file>`) at every change of state, before you end the turn. No secrets, no names or emails of players.

```
### fxp-full-send run
Item: 1 of 2 (#a, #b)
State: queued | planning | building | landing | done | parked | paused
Coordinator: <thread link>
Questions: <open owner questions, or none>

| Issue | State | Branch | Developer (thread, model) | Worktree | Head | PR | Criteria (URL, hash) | Counts |
|---|---|---|---|---|---|---|---|---|
| #a | building | feat/a-short | <link>, claude-opus-5-6 | <path> | <sha> | - | <url> `<hash>` | fixes 0, test rounds 0, QA rounds 0, replacements 0, no progress 0 |

Staging: <last version and SHA, failed deploys 0>
Resume: <the next action, exact enough for a session that knows nothing else>
```

If the record and git or the PR disagree, git and the PR win: correct the record.

## 3. On every wake-up

A completion, a question or the 30-minute check wakes you. Handle everything that ended or asked first, then fill free developer slots, then move the landing queue. Then update the records and end the turn. If the check finds nothing changed, end the turn without a message.

**A developer ended:**
- a child still runs: wait for it;
- a question or a blocker: answer it, or call the Senior Developer, or ask the owner when only the owner may decide;
- an error: get the root cause, send the exact fix (files, change, why) and "continue"; count it per error;
- the PR is open and all children settled: put it in the landing queue;
- otherwise: send "continue".

`t3_thread_send` to a finished developer starts a new task and returns a new `taskId`. Record it; cancel only the latest.

**At the 30-minute check, for each running developer,** read only, never write to its worktree (on Debian: [debian.md](debian.md), step 2):
- `t3_thread_read` with `view: "activity"`;
- `git -C <worktree> log --oneline -3` and `git --no-optional-locks -C <worktree> status --short` (names only). Never open or print secret files (`.env*`, `.dev.vars*`, `*.pem`, `*.key`);
- the PR of its branch.

Progress is a new commit, a change in the list of changed files, new concrete work in its messages, or a running child that moved. Progress sets its no-progress count to 0. Time spent waiting for an answer does not count.
- 2 checks in a row without progress: ask for its status and any blocker, and to keep working after the reply.
- No progress at the next check either: replace it (step 4), or park the issue if it was replaced before.

## 4. Developers

**Brief:** the issue URL, the criteria URL, the expected files, the answers so far, `<branch>`, and these lines:

> First: `git fetch origin main && git switch --no-track -c <branch> origin/main`. Push only with `git push origin HEAD:refs/heads/<branch>`. Never force-push. Do not set the version or a final migration number: the coordinator does that at landing. Stay inside the issue: report other faults, do not fix them. Prove each criterion with `verify`. Then run `pnpm run check`, push and open the PR. If you need a decision, end your turn with 4 options and 1 recommended.

Start it with `delegate_task`: `mode: "async"`, `isolation: "worktree"`, model `claude-opus-5-6`, effort `high`. Before the first one, `orchestrator_capabilities` gives the provider and option names. On Debian: [debian.md](debian.md).

**Model failure** (quota, not available, crash; not a wrong result): retry once. Then a `gpt-6.2-sol` developer, `reasoningEffort: high`, continues the same branch. Tell the gate the model that wrote most of the change; the risk reviewer must be of a family that wrote none of it.

**Take over a branch** (replacement or model failure): `task_cancel` the old developer and wait until it and its children have settled. Two developers never write to one branch. The new brief is the old one plus the old worktree path, its head SHA, the last status and the error, and: "Do not start from `origin/main`. Start at `<head SHA>` in your own worktree. Bring over the uncommitted changes of `<old path>`, but no ignored or secret files (`.env*`, `.dev.vars*`, `*.pem`, `*.key`)."

## 5. Pause

On `pause`, or when the owner asks to stop:
1. Start nothing new. Finish a merge or a deploy that has already begun.
2. Tell each developer to commit, to push if `pnpm run check` passes (otherwise the commit stays local: write that in the record), and to stop. At the next wake-up, `task_cancel` any that still run. Their worktrees stay.
3. Set every open record to `paused` and write its `Resume` line.
4. Delete the scheduled check. Give the owner the state and the line `/fxp-full-send resume <items>`.

## 6. Resume

`resume` works from any session on the Mac. Do step 1 first: if another run is active, the items join its queue.
1. Read the records of the items. With no item number, find open issues with a paused record (`gh search issues --repo <owner/repo> --state open --match comments "fxp-full-send run"`).
2. Compare each row with git and the PR: `git fetch`, branch head, PR state, worktree on disk. Correct the record.
3. Create the scheduled check, set the records to their real state, with this thread as coordinator.
4. Continue at the `Resume` line. A developer continues in its old thread (`t3_thread_send`) or, if that is gone, a new one takes over the branch. Counts carry over.

## 7. End

- **After each item:** the summary, merged PR links, evidence links, every `UNCHECKED` line of the gate, parked PRs with the reason, new issues for bugs outside the scope, and the staging version with its deploy run.
- **After each merged PR:** in worktrees this run created, and only there, delete dependencies and build output: `node_modules`, `.next`, `.open-next`. Take the path from the record. Keep the worktree and the branch.
- **After the last item:** the run ends only when the last staging deploy is green or reported as blocked. Then delete the scheduled check, set the records to `done` or `parked`, make the review page if a screen changed, and report. Nothing watches between runs.
