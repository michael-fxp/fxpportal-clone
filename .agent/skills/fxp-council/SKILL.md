---
name: fxp-council
description: Trigger this if the user says 'fxp-council'. Reviews work with Opus 5.5 High first, then GPT Sol High only once Opus scores it 9/10 or higher.
---

# Council

Based on [t3dotgg/tstack council](https://github.com/t3dotgg/tstack/blob/main/skills/council/SKILL.md).

Before an audit, address outstanding PR comments, fix known issues, and run
relevant checks. Give council the updated implementation; do not defer known
fixes until reviews return. If the user wants to discard the implementation
and explore new ideas, skip fixes to code being replaced.

## Members

Use only these two delegates. Never substitute another model or effort.

| Delegate | T3 target |
| --- | --- |
| Opus 5.5 High | provider `claudeAgent`, model `claude-opus-5-5`, options `{effort: "high"}` |
| GPT Sol High | provider `codex`, model `gpt-6.1-sol`, options `{reasoningEffort: "high"}` |

In T3 Code, call `orchestrator_capabilities` once to confirm both models, then
`delegate_task` with `role: "review"`. If a member is unavailable, report it
and stop. Do not substitute.

## Order

1. Send the work to **Opus 5.5 High** only.
2. Below 9/10: decide which findings to accept, fix them, then start a new
   Opus round. Do not call Sol yet.
3. At 9/10 or higher: send the same work to **GPT Sol High** for a final check.
4. If Sol's findings lead to code changes, start again at step 1 with Opus.
5. Stop when both score 9/10 or higher on the same version of the work.

## Delegate brief

Give each delegate the request and the relevant context. For review or
feedback, keep their work read-only. Tell them to search with `rg` (ripgrep),
not `grep`, and to finish with a score out of 10 and a ranked list of findings.

Use `rg` for your own searches too.

## Rounds

Count each review by a delegate as part of a round. A fresh review after fixes
starts a new round. Opus rounds below 9/10 have no Sol entry; write `not run`.

## Report

If the work ends in a pull request, put the results at the end of the PR
description. Do not add a "Generated with Claude Code" line or any other AI
credit:

```markdown
## Council review

Rounds: 3

| Delegate | Round 1 | Round 2 | Round 3 |
| --- | --- | --- | --- |
| Opus 5.5 High | 7/10 | 9/10 | 9/10 |
| GPT Sol High | not run | 8/10 | 9/10 |
```

If a delegate gives no score, write `no score`. Do not invent one.
If the PR is open, edit the description. Do not post a comment for this.
If there is no PR, put the same results in the final reply only.

Summarize the useful findings, disagreements and recommended next steps.

## Scope

Accept a recommendation only when you agree with it. Do not let repeated
reviews cause scope creep; fight to keep scope limited.
