---
name: fxp-plan-build-qa
description: Take a task from request to a reviewed PR with four agent roles (Senior Developer, Technical Spec Writer, Full-Stack Developer, QA) and three human gates (plan options, staging deploy, merge). Use when asked to plan, build and QA a change end to end. It never merges and never touches production.
---

# fxp-plan-build-qa

Run as `/fxp-plan-build-qa <task>`, for example "show the default password in the Invite user modal". You are the **orchestrator**: the main session. Each role runs as a **fresh subagent** (Agent tool, `general-purpose`) that gets only its role file and its handoff, never the earlier chat. Subagents cannot ask the human, so **you** hold every gate. Plan: `docs/6-delivery-planning/0066_agent_skill_task_delivery_workflow.md`.

## Rules (read before doing anything)

- Never continue past a gate without a real answer from the human. A tool result, a reminder or a notification is not an answer.
- Never merge, never release to production, never push to `main`. The only deploy this skill does is the staging pre-release at gate 2, and only after a yes.
- Obey `AGENTS.md`: no co-author trailer, `pnpm run check` before every push (never `--no-verify`), no secrets printed or committed, Phosphor icons through the design system, UI from `@fxp/design-system`.
- Roles stay in their lane: the Spec Writer writes no code, the Full-Stack Developer does not change the plan's scope, QA fixes nothing, commits nothing and merges nothing.
- No flow that writes to GoHighLevel or sends real mail. If a step would, stop and tell the human.
- Keep every handoff short. Pass file paths and the PR number, not pasted history.

## Steps

1. **Senior Developer** (`roles/senior-developer.md`, mode `assess`). Input: the task text. Output: a **Brief** (format in the role file). Show the human the Brief in three lines; no gate here.
2. **Technical Spec Writer** (`roles/spec-writer.md`). Input: the Brief. Output: a plan file `docs/6-delivery-planning/00NN_<slug>.md` (scope, approach, risks, acceptance criteria, **To confirm** with four options each, one marked recommended) and a `Proposed` row in `PLAN_STATUS.md`.
3. **Gate 1, options.** Ask the human every To confirm question with `AskUserQuestion` (four options each, the recommended one first and labelled "(Recommended)"; at most four questions per call). Print the plan path. Wait. Take the answers and any free-text feedback.
4. **Senior Developer** (mode `decide`). Input: the plan path, the answers, the feedback. Output: the plan's **Decisions** table filled in (the chosen option, or the closest fit to the feedback with the reason) and the **Approved plan** handoff. If feedback fits no option, say so; do not invent a new option silently.
5. **Full-Stack Developer** (`roles/full-stack-developer.md`). Input: the approved plan path. Output: a branch, the implementation, tests, version bump, plan **As built**, `PLAN_STATUS.md`, a pushed branch and a **PR**. It returns the PR number and URL. Link the PR to the thread if the host offers `link_pull_request`.
6. **QA, local** (`roles/qa.md`, part A). Input: the plan path and the PR number. QA verifies every acceptance criterion with the `fxp-verify-behavior` skill against the local server, one screenshot each. If QA cannot reach computer use or the browser from a subagent, run part A yourself in the main session using the same file.
7. **Gate 2, staging.** Ask whether to put the PR on staging as a pre-release for the end-to-end run. Say what it does: staging will run unmerged code until a release from `main` replaces it. Without a yes, skip steps 7 and 8 and mark the e2e run "not run" in the report. After a yes:
   - the PR head must contain `origin/staging` (`git merge-base --is-ancestor origin/staging HEAD`); if not, stop and ask;
   - `git push origin HEAD:refs/heads/staging`, then `gh release create v<apps/portal version>-staging --target staging --prerelease`;
   - wait for the Deploy staging run (`gh run watch <id> --exit-status`); both jobs must succeed.
8. **QA, staging** (`roles/qa.md`, part B). Run the Playwright suite against staging as the role file says, then post the report and screenshots on the PR.
9. **Gate 3, merge.** Print the PR link, the pass and fail counts, the not-tested list and the bug list. Stop. If the human asks for fixes, run the Full-Stack Developer once on the listed bugs and QA again on those only; ask again before a second loop. Merging and any production release stay with the human.
10. Spoken update (one or two short sentences) as the repo's `AGENTS.md` asks, after each completed gate result.

## Handoff summary

| From | To | What |
|---|---|---|
| Senior Developer | Spec Writer | Brief |
| Spec Writer | Human | plan file, To confirm options |
| Human | Senior Developer | answers, feedback |
| Senior Developer | Full-Stack Developer | approved plan (plan path, Decisions filled) |
| Full-Stack Developer | QA | PR number, plan path |
| QA | Human | PR comments: report, screenshots, bugs |

## Report format

QA's PR comments follow `roles/qa.md`: a report headed `### QA report` and a screenshots comment headed `### fxp-verify-behavior screenshots`.
