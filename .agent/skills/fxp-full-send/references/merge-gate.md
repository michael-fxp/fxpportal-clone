# Merge gate

A PR merges only when `scripts/merge-gate.mjs` prints `GATE OPEN`. Rules and formats: `scripts/gate.mjs` (tests: `node --test .agent/skills/fxp-full-send/scripts/*.test.mjs`). Set `G=.agent/skills/fxp-full-send/scripts`. Use Node 22.

## 1. Criteria (Technical Writer, before the build)

One comment on the issue. Every later step uses these IDs.

```
### Acceptance criteria
| ID | Criterion | Check |
|---|---|---|
| AC1 | <one result a user or a test can see> | local |
| AC2 | <result> | external: GHL |
```

- `local` = can be proven on the local server or by a test. `external: <system>` = only GHL, real mail, real payments or another outside system can prove it. If in doubt, `local`.
- A criterion the owner wrote keeps the owner's words.
- Record the hash with the comment URL: `node $G/merge-gate.mjs hash --criteria <comment URL>`. The gate closes when the table changes.
- The developer and QA never edit the comment. If a criterion contradicts the issue or the code, the Technical Writer corrects its own, and writes the old text and the reason under the table; then record the new hash. A criterion the owner wrote goes to the owner.

## 2. Self-check (developer)

The developer proves its work with `verify` (headless, no key) before it says it is done. This posts no PR report and does not count as QA.

## 3. Risk review (before QA)

Needed when the PR changes deployed code for sign-in, access, money, migrations or personal data. The gate decides from the file paths. Also ask for one when the change does this in a file the paths do not catch.

One read-only reviewer from another model family than the developer's, one pass, on the head SHA. It posts:

```
### Risk review
Reviewed SHA: <40 characters>
Reviewer model: <model>
Blockers: none
```

or, in place of `Blockers: none`:

```
| File | Failing scenario | Resolution |
|---|---|---|
| path/file.ts:42 | <steps, input and the wrong result> |  |
```

A finding without a file, a line and a failing scenario is not a blocker. Neither is a fault that is the same on `main`: the reviewer lists it under the table as "older, not from this PR", and you open an issue for it. Do not widen the PR to fix it. Fill `Resolution` in the same comment: ``fixed in <40-character SHA>`` (a later commit of this PR) or ``refuted by `<test name>` ``. There is one pass: a fix does not need a new review.

`Reviewed SHA` must be one of the PR's own commits, and that commit must already have every kind of risk the PR has at the end. When a later commit adds a new kind (for example, the first migration), the gate asks for a new review. Ask for one yourself when a later commit adds a lot of new risky code.

## 4. QA (independent, on the final SHA)

Run `/fxp-qa` when the PR is next to land: `main` is merged, the version is set, `pnpm run check` passes, the head is pushed. Pass the criteria URL, the PR number, the head SHA and the QA model name. One fresh agent, never the developer. No-key mode.

**Model order:** `gemini-4-neon` → the same model once more → a model from another family than the developer's → Claude. Move on only when the model fails as a tool (not available, quota, crash, no report). A FAIL is a result: fix the code. The report names the model and any switch.

**A FAIL:** send the developer the root cause and the fix, then start again from "merge `main`". After 3 fix rounds, park the PR (SKILL.md, Limits). A broken environment (server, browser, model) is not a fix round.

## 5. Gate

```sh
node $G/merge-gate.mjs check --pr <n> --criteria <comment URL> --criteria-hash <hash> --developer-model <model>
```

- Exit 0: run the `Merge:` line it prints (squash, only that SHA). `DEPLOY yes` means a staging deploy follows ([landing.md](landing.md), step 3).
- Exit 1: fix every `BLOCK` line. Never edit a report, a criterion or the gate to open it.
- Exit 2: it could not decide. Treat it as closed.
- `UNCHECKED` lines go in the final report to the owner.
- If `main` moved after QA: merge it, run the check, push, run the gate again. It asks for a new QA when the PR's own changes or a file it shares with `main` changed. If it prints the `NOTE` about `main`, read the new commits; if the PR relies on them, run QA again.

## 6. Review page (once per run, when a screen changed)

```sh
node $G/review-page.mjs --run <name> --staging <version> --pr <n>=<criteria comment URL> [--pr ...]
```

It writes `~/Downloads/<name>-qa-review/index.html` from the evidence on the PRs. Give the owner the path. The page holds screenshots of the portal, so do not publish it. Its Copy Prompt starts [`/fxp-full-send fixes`](../modes/fixes.md).
