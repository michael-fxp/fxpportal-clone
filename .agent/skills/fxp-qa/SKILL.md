---
name: fxp-qa
description: Check a FutXPerform portal change like a user, driven in the user's Ardia browser, in its separate FXP QA profile, with `ardia browse` (macOS, the default), or by Playwright in headless Chromium (Linux/cloud) or a throwaway Helium window (macOS fallback when Ardia is not reachable) against the local dev server, via a subagent that captures screenshots (under 8 pages) or a silent demo video (8+ pages). Uses a feature map of roles, routes and flows (features/). Reports what was seen, failed requests and console errors. Use when asked to QA, verify, check or try a change in the browser. Posts one report with a PASS / FAIL / NOT CHECKED row per acceptance criterion and the tested SHA, plus the evidence, on the PR; never fixes, commits, pushes or merges.
---

# fxp-qa

`/fxp-qa <what to check>`, e.g. "closers onboarding: submit a player, request 200, no console errors, spacing right". You = **orchestrator**: pick role, fresh subagent walks and captures.

Files: `features/README.md` (feature map: roles, routes, flows; read before writing the walk), `scripts/dev-no-key.sh` (dev server without the dotenvx key), `scripts/chromium-cdp.sh` (Linux browser on CDP 9222), `scripts/walk-template.mjs` (proven walk: sign in, `/`, `/users`).

## Rules

- Local only: `pnpm dev` in `apps/portal`, `http://localhost:3000`. Never production, staging or Cloudflare. Helper refuses non-localhost.
- Key present (`apps/portal/.env.keys` or `DOTENV_PRIVATE_KEY_PRODUCTION`): `pnpm dev` loads production dotenvx file, treat integrations as live. No flow that writes to GHL or sends mail/messages; stop and report instead. Local DB writes fine.
- Sign in only as throwaway local admin. Never read or print `.env.keys`, `.env*` values, tokens, cookies, headers. Never type real credentials.
- Report only. Outward writes: PR comments + GitHub `user-attachments` (run steps 6, 7). No fix, commit, push, merge, deploy.
- No key (cloud agents): `pnpm dev` starts but every value stays ciphertext and sign-in returns 500 (`DOTENV_PRIVATE_KEY is not set.`). Use `scripts/dev-no-key.sh`: plain local stand-ins, GHL to a dead port + `GHL_READ_ONLY=true`, fake mail/payment keys. Sign-in, local D1, pages work; GHL data, mail, payments, CV generator, search do not: list flows needing them under Not checked.
- Ardia (macOS default) = the user's running Ardia, always in its **FXP QA** profile (own cookies and logins; never the Personal profile, never the user's tabs). Get its id: `ardia call profiles.list --json` (name `FXP QA`); missing → `ardia call profiles.create -p name="FXP QA" -p color=green`. Use `--profile <id>`: the name does not resolve. `export AGENT_BROWSER_SESSION=fxp-qa` first so every `ardia browse` works only in tabs it opened (a `$A`-style command variable does not split in zsh). The helper's localhost guard does not apply here: check every URL is `http://localhost:3000` before you open it.
- Helium (macOS fallback) = separate throwaway profile (no logins, no extensions). User's Helium untouched; stop only the helper's process.
- Playwright = **Flashwright** (`flashwright-test`, a faster drop-in fork of Playwright 1.64.1). The portal's `@playwright/test` dependency is an alias to it, so import from `@playwright/test` as before and run on **Node 22** (`node -v`; never Bun). Missing browser → `pnpm --filter @fxp/portal exec playwright install chromium`.
- Browser by OS: macOS → Ardia (`ardia --version` works and `ardia windows` exits 0; exit 2 = Ardia not running or its command control is off in Settings, then fall back to `verify:helium`, which hardcodes `/Applications/Helium.app`, and say so in the report). Linux → `scripts/chromium-cdp.sh start|stop` + walk records network/console itself (`walk-template.mjs`); `--video` needs Helium helper, so on Linux a video run records with Playwright `recordVideo` or reports no video.
- Dark mode only, unless request asks dark and light. Then finish whole walk dark, then light.

## Independent gate

`fxp-qa` is the independent check and the only QA report on a PR. `verify` is the developer's own headless check and posts no report. For a PR:

- Tested code = the PR head. `git rev-parse HEAD` must equal the SHA in the handoff and the PR's `headRefOid`, with `git status --porcelain` empty, before the walk and again before you post. If not, stop: no report.
- Criteria = the `### Acceptance criteria` table (URL in the handoff), else the plan's or issue's list, numbered AC1, AC2, … in order. Never edit, reword, merge or drop one. Every criterion gets exactly one row.
- You did not build it. Do not take a result from the PR text, the developer's `verify` run or an earlier report.
- `PASS` = you saw it on this SHA. Evidence names the test or command in backticks (one you ran), the capture file or the video time. `FAIL` = you saw it break, or its precondition is missing. `NOT CHECKED` = only for a criterion marked `external: <system>`, with the reason; a `local` one that you did not check blocks the merge.
- No UI in a criterion → no capture: run the test or command and quote its result line. No criterion with UI → skip browser and role; "Role: none".
- State your own model. If an earlier model failed as a tool, copy the `Model switch` line from the handoff. A FAIL is never a reason to change the model.

## Pick role

Find the feature in `features/README.md`: use its routes, role, preconditions and proof. Missing feature → walk from source routes (`apps/portal/src/app`), add nothing to the map (report it under Not checked as "unmapped"). Write expectations (one line each), then walk as numbered steps (step = one user action or check). Count **pages** = distinct paths. Same path in other theme, width, tab, query or with modal = same page; redirect to another path = new page.

| Pages | Role | Evidence |
|---|---|---|
| < 8 | `roles/qa-screenshot.md` | 1 screenshot per expectation |
| 8+ | `roles/qa-video.md` | 1 silent demo video |

Choose by page count only. Report page count, step count, role.

## Orchestrator steps

1. Write expectations + walk, count pages, pick role.
2. Launch (each step idempotent):
   - Deps: `node_modules` missing → `pnpm install` at root (else `wrangler: not found`, `Cannot find module 'react-pdf'`).
   - DB: `pnpm --filter @fxp/portal db:migrate:local` (ready = table ends with last migration ✅).
   - Server: `curl -s -o /dev/null -w '%{http_code}' localhost:3000/login`. Not 200 → start in background with stdin closed (`</dev/null`; Next's interactive upgrade prompt otherwise grabs the TTY): key present → `pnpm dev` in `apps/portal`; no key → `.agent/skills/fxp-qa/scripts/dev-no-key.sh`. Remember you started it.
   - Admin: fresh DB → `printf '%s\n' qa-admin@example.test 'QA Admin' "$PW" | pnpm --filter @fxp/portal bootstrap:admin` (non-TTY reads 3 lines; `$PW` = random 8+ chars you generate, never printed in report). "An active administrator already exists" → use known throwaway creds or ask user.
   - Doctor (run first whenever anything looks off): `/login` 200; `POST /api/auth/sign-in/email` with the admin returns 200 (500 = key/env problem, see Rules); port 3000 owned by the server you started (`ss -ltnp | grep 3000`).
3. One fresh subagent (Agent, `general-purpose`, foreground). Handoff: this file's path, role file path, expectations, walk, PR number, head SHA, criteria URL and model if given, admin creds. Nothing else.
   - Subagent can't run Playwright → run role yourself.
   - Already a subagent (e.g. QA in `fxp-full-stop`) → follow role file yourself.
   - Screenshot run grew to 8+ pages → fresh `qa-video` subagent with longer walk.
4. Stop dev server if you started it. Print report + evidence link.

## Run steps (role follows)

Ardia (macOS default). `export AGENT_BROWSER_SESSION=fxp-qa`, `QA=<FXP QA profile id>`, evidence in `$OUT` (`mktemp -d`).

1. Open: `ardia browse open http://localhost:3000/login --profile $QA --capture-console`, then `ardia browse set media dark` (light pass: `set media light`). Sign in through the form (`ardia browse fill 'role=textbox[name="Email"]' ...`, password from the handoff, never echoed or captured; take no evidence of the sign-in). `ardia browse network requests --clear` after sign-in so the log starts with the walk. `--blur` equivalent: pipe a script into `ardia browse addinitscript --stdin` that appends `<style><selectors> { filter: blur(8px) !important }</style>` once the DOM exists (on `DOMContentLoaded` while loading); check one blurred element with `ardia browse eval 'getComputedStyle(document.querySelector("<sel>")).filter'`; point at real names, emails, figures (e.g. `table td`).
2. Walk with `ardia browse` only (no computer use, not the user's own tabs): `open <localhost url>` for each new path, role selectors (`role=button[name="Save"]`, `find role button click --name "Save"`, `fill`, `select`, `check`), `wait --load` or `wait <sel>` before each capture. Each action prints what it changed (new nodes, URL, POSTs); read that. Look at every capture for layout, spacing, wording, states DOM tests miss. Expectations in order, capture per role. A command fails → say so; no visual claim (network/console part still stands).
3. Logs, then stop: `ardia browse network requests --json | jq '[.data.requests[] | {method, url, resourceType, status, failed}]' > $OUT/network.json` (the raw JSON holds request and response headers: never save, print or post it), `ardia browse console > $OUT/console.txt`, `ardia browse errors > $OUT/errors.txt`. Then `ardia browse close` and confirm `Session fxp-qa closed`. Never close or navigate other tabs; never touch the Personal profile.
4. Read the logs: every request with status ≥ 400 or a failure, every console error/warning, every page error. 307 to `/login` = normal. Redact secret-looking query values (token, code, key, secret, password, signature) before any of it goes in the report.
5. Check evidence per role. Nothing unblurred may show real name, email, figure, token, cookie, header, credential. If so, delete and recapture with a wider blur.

Playwright (Linux, and macOS when Ardia is not reachable):

1. Start browser helper in background (port 9222 free). Linux: `.agent/skills/fxp-qa/scripts/chromium-cdp.sh start`, sign in inside the walk (template does it). macOS fallback, plus role flags:

   ```sh
   VERIFY_EMAIL=... VERIFY_PASSWORD=... pnpm --filter @fxp/portal verify:helium \
     --url http://localhost:3000/<page> --out /tmp/fxp-verify.json --seconds 300 --login \
     --blur "<css selector>"
   ```

   Starts Helium (`--remote-debugging-port=9222`, temp `--user-data-dir`), attaches Playwright (`chromium.connectOverCDP`), records requests (URL, status, failure), console, page errors to JSON. Always `--login` (signs in from `VERIFY_EMAIL`/`VERIFY_PASSWORD`, never captured). No headers/cookies recorded; secret-looking URL values and console text redacted. `--blur` = CSS selectors blurred on every page; point at real names, emails, figures (e.g. `table td`).
2. Walk with Playwright only (no computer use): one script, `chromium.connectOverCDP("http://127.0.0.1:9222")`, existing context and page (signed in). Use role-based locators (`getByRole`, `getByLabel`), `waitForLoadState`/`expect` before each capture. Look at every capture for layout, spacing, wording, states DOM tests miss. Expectations in order, capture per role. Playwright fails → say so; no visual claim (network/console part still stands).
3. Stop (kill only what you started, never by process name). Linux: `chromium-cdp.sh stop`, confirm `Chromium stopped, profile deleted.`; evidence + `log.json` in `$OUT` survive. macOS: `touch /tmp/fxp-verify.json.stop` (or let `--seconds` end). Confirm `Helium stopped, profile deleted.` and no `helium-verify-*` dir left in temp.
4. Read `/tmp/fxp-verify.json` (Linux: `$OUT/log.json`): `summary`, every `network` entry with `failure` or status ≥ 400, every `console` error/warning, all `pageErrors`. 307 to `/login` = normal.
5. Check evidence per role. Nothing unblurred may show real name, email, figure, token, cookie, header, credential. If so, delete and recapture with wider `--blur` (Linux: `BLUR=` selectors for the walk).
6. Post report on PR: `gh pr view --json number,url -q .number` (current branch) unless handoff gave number. Write to temp file, `gh pr comment <number> --body-file <file>`. Check text has no token, cookie, header, `.env` value, credential first. No PR → print report + local evidence paths, say none posted, don't create PR, keep evidence. Delete JSON + temp file after.
7. Upload evidence as GitHub `user-attachments` (always, once step 5 passes) and post the second comment per role with `gh pr comment --attach` (up to 50 files per comment; PR branch untouched, no evidence branch needed). GitHub scopes attachments to this private repo and rewrites them in `body_html` to short-lived signed `private-user-images.githubusercontent.com` URLs so both github.com and embedded PR viewers render them without a browser session. Never put a token in a URL or comment.

   ```sh
   gh pr comment <number> --body-file /tmp/fxp-qa-evidence.md --attach <file1> --attach <file2>
   ```

   If the body file references an attached file (e.g. `![alt](./1-slug.png)`), `gh` rewrites it to the uploaded `https://github.com/user-attachments/assets/<uuid>` URL (paths relative to the body file's directory, else cwd). To upload before editing an existing comment via `gh api -X PATCH`, POST the file bytes to `https://uploads.github.com/user-attachments/assets?name=<filename>&content_type=<mime>&repository_id=<repo_id>` with `Authorization: Bearer $(gh auth token)` and `Accept: application/json`, then embed the returned `url`. Delete local evidence + body file after.

## Evidence rules

- Real user path only: UI clicks/typing via role locators. No test-only endpoints, internal setters, direct DB writes to fake a result (seeding preconditions is fine, say so).
- Capture action and resulting state, not only the final screen. Mutation → also a second read-only view (reload, list page, or `wrangler d1 execute portal-db-local --local` SELECT) proving it persisted.
- Side effects that leave the app (GHL, mail, payments) are never triggered; say "not checked: external" instead.
- A failing journey stays failing: never weaken an expectation to pass; missing precondition → FAIL with reason, note it in the feature's Gotchas via a separate PR.
- Proof of one entry point is not proof of another the map lists.
- Evidence survives cleanup until uploaded (step 7); only then delete.

## Report format

Print and post (run step 6), headed `### fxp-qa report`. Post it as Markdown, not in a code block: the merge gate (`fxp-full-send/scripts/merge-gate.mjs`) reads the lines and the table. Without a PR or criteria, leave out the table.

```
Verify: <what>   Branch: <name>   Date: <date>
Tested SHA: <40 characters>
QA model: <model and effort>
Model switch: <model> failed as a tool: <error>          (only after a switch)

| ID | Result | Evidence |
|---|---|---|
| AC1 | PASS | 1-saved.png |
| AC2 | PASS | `saves once on a double click` (portal tests, 1 passed) |
| AC3 | NOT CHECKED | external: GHL is off in no-key mode |

Role: qa-screenshot | qa-video | none, <pages> pages, <steps> steps
Steps: numbered, one phrase each
Evidence: one phrase per screenshot or video section
Failed requests: one line each, `METHOD URL (redacted) status`; "none" if none
Console: one line each, `type: short text`; "none" if none
Expectations beyond the criteria: one line each, `PASS|FAIL phrase (screenshot or mm:ss)`
Not checked: one phrase each, with reason
```

Concise: one short phrase per line item, no full sentences, no repeats across sections. Factual: what was seen, not what to change.
