---
name: fxp-grilling
description: Trigger this if the user says 'fxp-grilling'. Grills the user relentlessly about a plan, decision or idea in rounds of numbered questions with a recommended answer each, until every branch is settled. Then writes the shared understanding as one GitHub issue. Creates no files.
---

# Grilling

Based on [mattpocock/skills grilling](https://github.com/mattpocock/skills/blob/main/skills/productivity/grilling/SKILL.md) (MIT).

Interview the user relentlessly until you reach a shared understanding. Map this as a **design tree**: every decision branches into the decisions that hang off it.

Work the tree in **rounds**. The **frontier** is every decision whose prerequisites are already settled: the questions you can ask _now_ without guessing at answers you haven't heard yet. Ask the whole frontier in one round: number each question and give your recommended answer. Then wait for the user's answers before the next round.

Format a round like so:

```
❓ **Q1** - **<question title>**: <question body, might be multiple paragraphs, including multiple choices>

➡️ <your recommended answer>

---

❓ **Q2** - **<question title>**: <question body, might be multiple paragraphs, including multiple choices>

➡️ <your recommended answer>
```

Word each question so "yes" accepts your recommended answer.

Each round the user answers reshapes the tree: settled decisions push the frontier outward and unblock questions that depended on them. Recompute the frontier and ask the next round. A question whose answer depends on another question still open in this round belongs to a _later_ round, not this one.

Finding _facts_ is your job, never the user's. When a frontier question needs a fact from the environment (the code, the database, GitHub, tools), dispatch a sub-agent with a fresh context window to find it; don't ask the user for anything you could look up yourself. The _decisions_ are the user's: put each to them and wait.

The session is done when the frontier is empty: every branch of the design tree visited, nothing left silently assumed. Do not act on it until the user confirms you have reached a shared understanding.

## No files

Do not create, edit or commit any file in the repository or anywhere else during or after the session: no plan, no PRD, no notes, no scratch file. The only output is the GitHub issue below.

## The GitHub issue

When the user confirms the shared understanding, write it as one issue in the current repository with `gh issue create`. Pass the body on stdin (`--body-file -` with a heredoc), so no file is written.

- **Title:** a short statement of the outcome, for example `PRD: Opportunity Bank page (staff CRUD table)`.
- **Body:**
  - `## Summary`: the goal in two or three sentences.
  - `## Decisions`: a table with one row per settled question (`#`, `Topic`, `Decision`), in the order they were settled.
  - `## Scope`: in scope and out of scope.
  - `## Acceptance criteria`: numbered, testable (Given / When / Then where it helps).
  - `## Open questions`: only items the user explicitly deferred. Omit the section when there are none.
  - `## Related`: linked issues and PRs (`#123`), when there are any.
- **Labels:** add `PRD` when the issue describes a change to build. Add other labels only when they already exist (`gh label list`); never create a label.
- **Parent epic:** when the user names an epic, link the issue as its sub-issue.

Repository rules apply to the issue:

- No AI credit in the body: no "Generated with Claude Code" line or similar footer.
- No secrets, `.env` values or personal details of real players. Use made-up `@example.test` data in examples.
- Mention people only by role or with the `@login` they gave you.

After `gh issue create`, give the user the issue URL and a one-line summary of what it records.
