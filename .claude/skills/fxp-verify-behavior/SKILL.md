---
name: fxp-verify-behavior
description: Check a change in the FutXPerform portal like a user would, in a real throwaway Helium window against the local dev server. Reports what was seen plus failed requests and console errors. Use when asked to verify, check or try a change in the browser. Posts the report as a comment on the PR; it never fixes, commits, pushes or merges.
---

# fxp-verify-behavior

Run as `/fxp-verify-behavior <what to check>`, for example "closers onboarding: submit a player, request returns 200, no console errors, spacing looks right". Write down the expectations first, one line each; the report gives a pass or fail per line.

## Rules (read before doing anything)

- Local dev server and local database only (`pnpm dev` in `apps/portal`, `http://localhost:3000`). Never production or staging, never Cloudflare. The helper refuses any host other than localhost.
- The local server loads the production dotenvx file, so treat every external integration as live: no flow that writes to GoHighLevel (GHL) or sends mail or messages. If a step would, stop and report it instead of doing it. Writes to the local database are fine.
- Sign in only as the throwaway local admin. Never read or print `.env.keys`, `.env*` values, tokens, cookies or request headers. Never type real credentials of anyone.
- Report only. The one outward write is the report comment on the PR (step 7). Do not fix code, commit, push, merge or deploy. Deploys stay a human GitHub release.
- The Helium window is a separate throwaway profile: no saved logins, no extensions. The user's own Helium stays untouched; stop only the process the helper started.

## Steps

1. Dev server: check `curl -s -o /dev/null -w '%{http_code}' localhost:3000/login`. If it is not 200, start `pnpm dev` in `apps/portal` in the background and wait until it is. Remember whether you started it; stop it at the end only if you did. Make sure the local database is migrated (`pnpm --filter @fxp/portal db:migrate:local`) and the local throwaway admin exists (`pnpm --filter @fxp/portal bootstrap:admin`, local only; ask the user for the local credentials if you do not have them).
2. Start the helper in the background (port 9222 must be free):

   ```sh
   VERIFY_EMAIL=... VERIFY_PASSWORD=... pnpm --filter @fxp/portal verify:helium \
     --url http://localhost:3000/<page> --out /tmp/fxp-verify.json --seconds 300 [--login]
   ```

   It starts Helium with `--remote-debugging-port=9222` and a temp `--user-data-dir`, attaches Playwright with `chromium.connectOverCDP`, and records requests (URL, status, failure), console messages and page errors to the JSON file. `--login` signs in on `/login` from `VERIFY_EMAIL` and `VERIFY_PASSWORD`; otherwise sign in through the window. Headers and cookies are never recorded, and secret-looking URL values and console text are redacted.
3. Walk the flow in the Helium window with computer use (the `computer-use` skill; request access to Helium, then screenshots, clicks, typing). Look for layout, spacing, wording and states that DOM tests miss, and take a screenshot at each expectation. If computer use is not available, say so in the report and do not claim the visual check was done; the network and console part still stands.
4. Stop recording: `touch /tmp/fxp-verify.json.stop` (or let `--seconds` run out). The helper writes the JSON, quits its Helium and deletes the profile. Confirm the line `Helium stopped, profile deleted.` and that no `helium-verify-*` folder is left in the temp dir.
5. Read `/tmp/fxp-verify.json`: `summary`, then every `network` entry with a `failure` or a status of 400 or more, every `console` entry of type `error` or `warning`, and all `pageErrors`. Redirects (307) on the way to `/login` are normal.
6. Stop the dev server if you started it.
7. Post the report on the PR: find it with `gh pr view --json number,url -q .number` (current branch); if the user gave a PR number, use that. Write the report to a temp file and run `gh pr comment <number> --body-file <file>`. Before posting, check the text holds no token, cookie, header, `.env` value or credential; always upload the screenshots (see below); never post one that shows a token, cookie, header or credential. If the branch has no PR, print the report and say none was posted; do not create a PR. Delete the JSON and the temp file afterwards.
8. Upload the screenshots, always: save them as PNG files, then put each on the `verify-screenshots` branch with `gh api -X PUT repos/<owner>/<repo>/contents/pr-<number>/<file>.png -f message=... -f branch=verify-screenshots -f content="$(base64 < file)"` (create the branch from `main` once with `gh api -X POST repos/<owner>/<repo>/git/refs`; the API does not run the pre-push hook and leaves the PR branch alone). Post a second PR comment headed `### fxp-verify-behavior screenshots` with one caption and `![alt](https://github.com/<owner>/<repo>/blob/verify-screenshots/pr-<number>/<file>.png?raw=true)` per image. Delete the local PNGs afterwards. If computer use or the driver gave no screenshot, take them with Playwright over the same debug port.

## Report format

Print it, and post the same text on the PR (step 7). Start the comment with the heading `### fxp-verify-behavior report`.

```
Verify: <what was checked>   Branch: <name>   Date: <date>
Steps: numbered, what was done and seen
Screenshots: what each shows (uploaded in step 8)
Failed or 4xx/5xx requests: method, URL (redacted), status or failure; "none" if none
Console errors and warnings: type, text; page errors; "none" if none
Expectations: one line each, PASS or FAIL with the evidence
Not checked: anything skipped and why
```

Keep it factual: say what was seen, not what should be changed.
