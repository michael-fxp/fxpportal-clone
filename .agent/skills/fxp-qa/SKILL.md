---
name: fxp-qa
description: Check a FutXPerform portal change like a user, driven by Playwright in a throwaway Helium window against the local dev server, via a subagent that captures Playwright screenshots (under 8 pages) or a silent Playwright demo video (8+ pages). Reports what was seen, failed requests and console errors. Use when asked to QA, verify, check or try a change in the browser. Posts report and evidence on the PR; never fixes, commits, pushes or merges.
---

# fxp-qa

`/fxp-qa <what to check>`, e.g. "closers onboarding: submit a player, request 200, no console errors, spacing right". You = **orchestrator**: pick role, fresh subagent walks and captures.

## Rules

- Local only: `pnpm dev` in `apps/portal`, `http://localhost:3000`. Never production, staging or Cloudflare. Helper refuses non-localhost.
- Local server loads production dotenvx file: treat integrations as live. No flow that writes to GHL or sends mail/messages; stop and report instead. Local DB writes fine.
- Sign in only as throwaway local admin. Never read or print `.env.keys`, `.env*` values, tokens, cookies, headers. Never type real credentials.
- Report only. Outward writes: PR comments + GitHub `user-attachments` (run steps 6, 7). No fix, commit, push, merge, deploy.
- Helium = separate throwaway profile (no logins, no extensions). User's Helium untouched; stop only the helper's process.
- Playwright = **Flashwright** (`flashwright-test`, a faster drop-in fork of Playwright 1.64.1). The portal's `@playwright/test` dependency is an alias to it, so import from `@playwright/test` as before and run on **Node 22** (`node -v`; never Bun). Missing browser → `pnpm --filter @fxp/portal exec playwright install chromium`.
- Dark mode only, unless request asks dark and light. Then finish whole walk dark, then light.

## Pick role

Write expectations (one line each), then walk as numbered steps (step = one user action or check). Count **pages** = distinct paths. Same path in other theme, width, tab, query or with modal = same page; redirect to another path = new page.

| Pages | Role | Evidence |
|---|---|---|
| < 8 | `roles/qa-screenshot.md` | 1 screenshot per expectation |
| 8+ | `roles/qa-video.md` | 1 silent demo video |

Choose by page count only. Report page count, step count, role.

## Orchestrator steps

1. Write expectations + walk, count pages, pick role.
2. Dev server: `curl -s -o /dev/null -w '%{http_code}' localhost:3000/login`. Not 200 → start `pnpm dev` in `apps/portal` in background, wait; remember you started it. Migrate local DB (`pnpm --filter @fxp/portal db:migrate:local`), ensure throwaway admin (`pnpm --filter @fxp/portal bootstrap:admin`, local only; ask user for creds if unknown).
3. One fresh subagent (Agent, `general-purpose`, foreground). Handoff: this file's path, role file path, expectations, walk, PR number if given, admin creds. Nothing else.
   - Subagent can't run Playwright → run role yourself.
   - Already a subagent (e.g. QA in `fxp-full-stop`) → follow role file yourself.
   - Screenshot run grew to 8+ pages → fresh `qa-video` subagent with longer walk.
4. Stop dev server if you started it. Print report + evidence link.

## Run steps (role follows)

1. Start helper in background (port 9222 free), plus role flags:

   ```sh
   VERIFY_EMAIL=... VERIFY_PASSWORD=... pnpm --filter @fxp/portal verify:helium \
     --url http://localhost:3000/<page> --out /tmp/fxp-verify.json --seconds 300 --login \
     --blur "<css selector>"
   ```

   Starts Helium (`--remote-debugging-port=9222`, temp `--user-data-dir`), attaches Playwright (`chromium.connectOverCDP`), records requests (URL, status, failure), console, page errors to JSON. Always `--login` (signs in from `VERIFY_EMAIL`/`VERIFY_PASSWORD`, never captured). No headers/cookies recorded; secret-looking URL values and console text redacted. `--blur` = CSS selectors blurred on every page; point at real names, emails, figures (e.g. `table td`).
2. Walk with Playwright only (no computer use): one script, `chromium.connectOverCDP("http://127.0.0.1:9222")`, existing context and page (signed in). Use role-based locators (`getByRole`, `getByLabel`), `waitForLoadState`/`expect` before each capture. Look at every capture for layout, spacing, wording, states DOM tests miss. Expectations in order, capture per role. Playwright fails → say so; no visual claim (network/console part still stands).
3. Stop: `touch /tmp/fxp-verify.json.stop` (or let `--seconds` end). Confirm `Helium stopped, profile deleted.` and no `helium-verify-*` dir left in temp.
4. Read `/tmp/fxp-verify.json`: `summary`, every `network` entry with `failure` or status ≥ 400, every `console` error/warning, all `pageErrors`. 307 to `/login` = normal.
5. Check evidence per role. Nothing unblurred may show real name, email, figure, token, cookie, header, credential. If so, delete and recapture with wider `--blur`.
6. Post report on PR: `gh pr view --json number,url -q .number` (current branch) unless handoff gave number. Write to temp file, `gh pr comment <number> --body-file <file>`. Check text has no token, cookie, header, `.env` value, credential first. No PR → print report + local evidence paths, say none posted, don't create PR, keep evidence. Delete JSON + temp file after.
7. Upload evidence as GitHub `user-attachments` (always, once step 5 passes) and post the second comment per role with `gh pr comment --attach` (up to 50 files per comment; PR branch untouched, no evidence branch needed). GitHub scopes attachments to this private repo and rewrites them in `body_html` to short-lived signed `private-user-images.githubusercontent.com` URLs so both github.com and embedded PR viewers render them without a browser session. Never put a token in a URL or comment.

   ```sh
   gh pr comment <number> --body-file /tmp/fxp-qa-evidence.md --attach <file1> --attach <file2>
   ```

   If the body file references an attached file (e.g. `![alt](./1-slug.png)`), `gh` rewrites it to the uploaded `https://github.com/user-attachments/assets/<uuid>` URL (paths relative to the body file's directory, else cwd). To upload before editing an existing comment via `gh api -X PATCH`, POST the file bytes to `https://uploads.github.com/user-attachments/assets?name=<filename>&content_type=<mime>&repository_id=<repo_id>` with `Authorization: Bearer $(gh auth token)` and `Accept: application/json`, then embed the returned `url`. Delete local evidence + body file after.

## Report format

Print and post (run step 6), headed `### fxp-qa report`.

```
Verify: <what>   Branch: <name>   Date: <date>
Role: qa-screenshot | qa-video, <pages> pages, <steps> steps
Steps: numbered, one phrase each
Evidence: one phrase per screenshot or video section
Failed requests: one line each, `METHOD URL (redacted) status`; "none" if none
Console: one line each, `type: short text`; "none" if none
Expectations: one line each, `PASS|FAIL phrase (screenshot or mm:ss)`
Not checked: one phrase each, with reason
```

Concise: one short phrase per line item, no full sentences, no repeats across sections. Factual: what was seen, not what to change.
