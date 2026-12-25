# Debian

The linked Debian machine adds capacity for developers and QA. The Mac still coordinates, lands, merges and deploys, and is the fallback for all the rest.

## 1. Before Debian gets work

- **Trial:** Debian takes normal work only after one small UI issue went from assignment to an open PR there without a secret, and QA on the Mac passed the same SHA. The result is recorded on issue #739.
- **Link:** `t3_environment_links` shows Debian as `reachable`. If not, use the Mac and ask nothing.
- **No credentials:** add none. Never copy a key, token or login to Debian, and put none in a brief.
- **Secrets key:** the Mac has no shell there, so each Debian agent checks first, by file name only, and never opens one:
  - a `.env.keys` in its own checkout: it stops;
  - a `.env.keys` elsewhere (another checkout or a parent folder): it reports the path.
  In both cases tell the owner and give the work to the Mac. Only when the owner says to go on does Debian work again, and only in a checkout without a key.

## 2. Developers

- At most 2 developers, both machines together.
- Start with `delegate_task`: `mode: "async"`, `isolation: "worktree"`, and in `target` the Debian `environmentId`, the `projectId` there (`t3_project_list`), model `claude-opus-5-6`, effort `high`. `orchestrator_capabilities` with that `environmentId` gives the provider names. The fallback model runs on the Mac (run.md, step 4).
- **Brief:** the one of run.md, step 4, plus:

  > You run on Debian in no-key mode (the `verify` skill starts it). Use Node 22 through mise; the shell default is older. First check by name only for a `.env.keys` in your worktree, its parent folders and every checkout that `git worktree list` names (their `apps/*` too); never open or copy a secret file. If one is in your worktree, stop. Report every path you found, also when there is none.

- **Full check there:** it takes about an hour. Keep the default `FXP_TEST_CONCURRENCY`: with 4 or more, a timing test fails from load alone. Count that time before you call a developer stuck.
- **Record:** write "on Debian" after the model, and the worktree path there.
- **30-minute check:** read its thread with the `environmentId`. The Mac sees only what it pushed.
- **Take over** (replacement or model failure): start the Mac developer from the last pushed commit. The Mac cannot read what is uncommitted on Debian.
- **Clean up** (run.md, step 7): after the merge, ask the developer's thread to delete the dependencies and build output in its own worktree.
- **Send back a fix:** the Mac may have pushed to the branch at landing. Tell the developer: `git fetch origin <branch>` and fast-forward to it before it edits.

## 3. Landing and QA

Land on the Mac: `git fetch origin <branch>`, add a Mac worktree on it, then [landing.md](landing.md). QA may run on Debian instead, on the pushed final SHA, in a new worktree, in no-key mode, with the same model order and report.

## 4. Dropped link

The link is dropped when Debian is not `reachable` or the task cannot be read.

1. Wait for 2 scheduled checks.
2. `task_cancel` the task (it may not reach Debian). Start a Mac developer from the last pushed commit (`origin/<branch>`, or `origin/main` if it pushed none) on a **new branch**, `<branch>-mac`.
3. The old branch is dead: the new developer never pushes to it, and the PR moves to the new branch (close an old PR with a note). Two developers never write to one branch.
4. When Debian is back, cancel the old task again and ignore what it pushed.
