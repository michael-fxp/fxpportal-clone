---
name: fxp-qa
description: Check a change in the FutXPerform portal like a user would, in a real throwaway Helium window against the local dev server, through a subagent that captures screenshots (fewer than 8 pages) or a demo video without audio (8 pages or more). Reports what was seen plus failed requests and console errors. Use when asked to QA, verify, check or try a change in the browser. Posts the report and the evidence on the PR; it never fixes, commits, pushes or merges.
---

# fxp-qa

Run as `/fxp-qa <what to check>`, for example "closers onboarding: submit a player, request returns 200, no console errors, spacing looks right". You are the **orchestrator**: you choose the role, and a fresh subagent does the walk and captures the evidence.

## Rules (read before doing anything)

- Local dev server and local database only (`pnpm dev` in `apps/portal`, `http://localhost:3000`). Never production or staging, never Cloudflare. The helper refuses any host other than localhost.
- The local server loads the production dotenvx file, so treat every external integration as live: no flow that writes to GoHighLevel (GHL) or sends mail or messages. If a step would, stop and report it instead of doing it. Writes to the local database are fine.
- Sign in only as the throwaway local admin. Never read or print `.env.keys`, `.env*` values, tokens, cookies or request headers. Never type real credentials of anyone.
- Report only. The outward writes are the PR comments and the evidence on its branch (run steps 6 and 7). Do not fix code, commit, push, merge or deploy. Deploys stay a human GitHub release.
- The Helium window is a separate throwaway profile: no saved logins, no extensions. The user's own Helium stays untouched; stop only the process the helper started.
- Dark mode only, for the walk and the evidence, unless the request explicitly asks for dark and light. Then finish the whole walk in dark mode before starting light mode.

## Choose the role

Write down the expectations, one line each, then the walk as numbered steps. A step is one thing the user does or checks: open a page, click, fill a form, switch theme or width, read a result. Then count the **pages** the walk visits: each distinct page (path) counts once, however many steps happen on it. The same page in the other theme, at another width, with another tab or query, or with a modal open is still one page; a redirect to another path is a new one. Choose by the page count:

| Pages in the walk | Role | Evidence |
|---|---|---|
| Fewer than 8 | `roles/qa-screenshot.md` | One screenshot per expectation |
| 8 or more | `roles/qa-video.md` | One demo video without audio |

Do not choose by anything else. State the page count, the step count and the role in the report.

## Steps (orchestrator)

1. Write the expectations and the walk, count the pages and choose the role.
2. Dev server: check `curl -s -o /dev/null -w '%{http_code}' localhost:3000/login`. If it is not 200, start `pnpm dev` in `apps/portal` in the background and wait until it is. Remember whether you started it. Make sure the local database is migrated (`pnpm --filter @fxp/portal db:migrate:local`) and the local throwaway admin exists (`pnpm --filter @fxp/portal bootstrap:admin`, local only; ask the user for the local credentials if you do not have them).
3. Start one fresh subagent (Agent tool, `general-purpose`, not in the background). Its handoff: the path of this file, the path of the role file, the expectations, the numbered walk, the PR number if the user gave one, and the throwaway admin's credentials. Nothing else from the chat.
   - If the subagent reports that computer use and Playwright were both out of reach, run the role yourself from the same handoff.
   - If you are already a subagent (for example QA in `fxp-plan-build-qa`), you cannot start another: follow the role file yourself.
   - If the role reports the walk grew to 8 pages or more in a screenshot run, start a fresh `qa-video` subagent with the longer walk.
4. Stop the dev server if you started it. Print the report and the evidence link.

## Run steps (the role follows these)

1. Start the helper in the background (port 9222 must be free), adding the role's flags:

   ```sh
   VERIFY_EMAIL=... VERIFY_PASSWORD=... pnpm --filter @fxp/portal verify:helium \
     --url http://localhost:3000/<page> --out /tmp/fxp-verify.json --seconds 300 --login \
     --blur "<css selector>"
   ```

   It starts Helium with `--remote-debugging-port=9222` and a temp `--user-data-dir`, attaches Playwright with `chromium.connectOverCDP`, and records requests (URL, status, failure), console messages and page errors to the JSON file. `--login` signs in on `/login` from `VERIFY_EMAIL` and `VERIFY_PASSWORD`, and always use it so the sign-in is never captured. Headers and cookies are never recorded, and secret-looking URL values and console text are redacted.

   `--blur` takes a CSS selector list and blurs what matches on every page; point it at whatever shows real names, emails and figures in the local database (for example `table td`).
2. Walk the flow in the Helium window with computer use (the `computer-use` skill; request access to Helium, then screenshots, clicks, typing). Look for layout, spacing, wording and states that DOM tests miss. Go through the expectations in order, capturing as the role says. If computer use is not available, drive the page with Playwright over the same debug port; if that fails too, say so in the report and do not claim the visual check was done; the network and console part still stands.
3. Stop recording: `touch /tmp/fxp-verify.json.stop` (or let `--seconds` run out). The helper writes the JSON, quits its Helium and deletes the profile. Confirm the line `Helium stopped, profile deleted.` and that no `helium-verify-*` folder is left in the temp dir.
4. Read `/tmp/fxp-verify.json`: `summary`, then every `network` entry with a `failure` or a status of 400 or more, every `console` entry of type `error` or `warning`, and all `pageErrors`. Redirects (307) on the way to `/login` are normal.
5. Check the evidence as the role says. Nothing unblurred may show a real name, email, figure, token, cookie, header or credential. If something does, delete it and capture again with a wider `--blur`.
6. Post the report on the PR: find it with `gh pr view --json number,url -q .number` (current branch), unless the handoff gave a PR number. Write the report to a temp file and run `gh pr comment <number> --body-file <file>`. Before posting, check the text holds no token, cookie, header, `.env` value or credential. If the branch has no PR, print the report and the local evidence paths and say none was posted; do not create a PR, and keep the evidence for the user. Delete the JSON and the temp file afterwards.
7. Upload the evidence, always, once step 5 has passed it, then post the second PR comment as the role says. It goes through the GitHub API, which does not run the pre-push hook and leaves the PR branch alone. The body goes in a file because the content is too long for a command argument. Give each file a new name, as the API refuses to overwrite without the old file's SHA.

   ```sh
   { printf '{"message":"QA evidence for PR <number>","branch":"<branch>","content":"'; base64 < <file> | tr -d '\n'; printf '"}'; } > /tmp/fxp-qa-upload.json
   gh api -X PUT repos/<owner>/<repo>/contents/pr-<number>/<date-time>-<slug>.<ext> --input /tmp/fxp-qa-upload.json
   ```

   If the role's branch does not exist yet, create it from `main` once with `gh api -X POST repos/<owner>/<repo>/git/refs -f ref=refs/heads/<branch> -f sha=<main sha>`. Delete the local evidence and the upload file afterwards.

## Report format

Print it, and post the same text on the PR (run step 6). Start the comment with the heading `### fxp-qa report`.

```
Verify: <what was checked>   Branch: <name>   Date: <date>
Role: qa-screenshot | qa-video, <pages> pages, <steps> steps
Steps: numbered, what was done and seen
Evidence: what the screenshots or the video show (uploaded in run step 7)
Failed or 4xx/5xx requests: method, URL (redacted), status or failure; "none" if none
Console errors and warnings: type, text; page errors; "none" if none
Expectations: one line each, PASS or FAIL with the evidence (screenshot name or video time)
Not checked: anything skipped and why
```

Keep it factual: say what was seen, not what should be changed.
