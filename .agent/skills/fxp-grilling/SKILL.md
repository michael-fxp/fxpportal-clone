---
name: fxp-grilling
description: Trigger this if the user says 'fxp-grilling'. Grills the user relentlessly about a plan, decision or idea one question at a time with AskUserQuestion (4 options, the recommended one first), until every branch is settled. Then writes the shared understanding as one GitHub issue. Creates no files.
---

# Grilling

Based on [mattpocock/skills grilling](https://github.com/mattpocock/skills/blob/main/skills/productivity/grilling/SKILL.md) (MIT).

Interview the user relentlessly until you reach a shared understanding. Map this as a **design tree**: every decision branches into the decisions that hang off it.

Work the tree **one question at a time**. The **frontier** is every decision whose prerequisites are already settled: the questions you can ask _now_ without guessing at answers you haven't heard yet. From the frontier, ask the single most important question, wait for the answer, then recompute the frontier and ask the next one. Never ask two questions at once.

## Ask with AskUserQuestion

Ask each question with the `AskUserQuestion` tool, one question per call, not as plain text:

- **One question per call.** Number questions across the session (`Q1`, `Q2`, ...) in the `question` text.
- **Each question stands on its own.** The user may see only the dialog, so name the thing being decided and include any fact you found that the choice depends on.
- **`header`:** a short topic chip, 12 characters at most, for example `Access`, `Storage` or `Delete`.
- **Exactly 4 options, mutually exclusive.** Put your recommended answer first and end its label with ` (Recommended)`. Use the `description` for the trade-off of each option. Do not add an "Other" option: the tool always offers a typed answer. When fewer than 4 real choices exist, fill the rest with genuine variants (a narrower or wider scope, a later phase, "Not now"), never padding that says the same thing twice.
- **`multiSelect: true`** only when the user may pick several options (for example, which roles get access); still 4 options, recommended first.
- **`preview`** only when the options are concrete artifacts to compare side by side: a code snippet, an ASCII layout or a schema.

When a question is open-ended and has no sensible fixed options (a name, a date, a free-text rule), still ask it with the tool: offer your 4 best guesses as options, and the user types the real answer.

If the `AskUserQuestion` tool is not available (another agent, or a non-interactive session), fall back to plain text, still one question per message, formatted like so:

```
❓ **Q1** - **<question title>**: <question body, including the context the choice depends on>

1. <option> (Recommended)
2. <option>
3. <option>
4. <option>

➡️ <your recommended answer and why, in one line>
```

The user answers with a number or types their own answer.

## After each answer

Each answer reshapes the tree: a settled decision pushes the frontier outward and unblocks questions that depended on it. Recompute the frontier and ask the next most important question. Drop any question the answer made moot.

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
