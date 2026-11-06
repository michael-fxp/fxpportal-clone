---
name: fxp-qa
description: Check a change in the FutXPerform portal like a user would, in a real throwaway Helium window against the local dev server. Records a demo video without audio and reports what was seen plus failed requests and console errors. Use when asked to QA, verify, check or try a change in the browser. Posts the report and the video on the PR; it never fixes, commits, pushes or merges.
---

# fxp-qa

Run as `/fxp-qa <what to check>`, for example "closers onboarding: submit a player, request returns 200, no console errors, spacing looks right". Write down the expectations first, one line each; the report gives a pass or fail per line.

## Rules (read before doing anything)

- Local dev server and local database only (`pnpm dev` in `apps/portal`, `http://localhost:3000`). Never production or staging, never Cloudflare. The helper refuses any host other than localhost.
- The local server loads the production dotenvx file, so treat every external integration as live: no flow that writes to GoHighLevel (GHL) or sends mail or messages. If a step would, stop and report it instead of doing it. Writes to the local database are fine.
- Sign in only as the throwaway local admin. Never read or print `.env.keys`, `.env*` values, tokens, cookies or request headers. Never type real credentials of anyone.
- Report only. The outward writes are the PR comments (steps 7 and 8) and the video on the `qa-videos` branch (step 8). Do not fix code, commit, push, merge or deploy. Deploys stay a human GitHub release.
- The Helium window is a separate throwaway profile: no saved logins, no extensions. The user's own Helium stays untouched; stop only the process the helper started.

## Steps

1. Dev server: check `curl -s -o /dev/null -w '%{http_code}' localhost:3000/login`. If it is not 200, start `pnpm dev` in `apps/portal` in the background and wait until it is. Remember whether you started it; stop it at the end only if you did. Make sure the local database is migrated (`pnpm --filter @fxp/portal db:migrate:local`) and the local throwaway admin exists (`pnpm --filter @fxp/portal bootstrap:admin`, local only; ask the user for the local credentials if you do not have them).
2. Start the helper in the background (port 9222 must be free):

   ```sh
   VERIFY_EMAIL=... VERIFY_PASSWORD=... pnpm --filter @fxp/portal verify:helium \
     --url http://localhost:3000/<page> --out /tmp/fxp-verify.json --seconds 300 --login \
     --video /tmp/fxp-qa.mp4 --blur "<css selector>"
   ```

   It starts Helium with `--remote-debugging-port=9222` and a temp `--user-data-dir`, attaches Playwright with `chromium.connectOverCDP`, and records requests (URL, status, failure), console messages and page errors to the JSON file. `--login` signs in on `/login` from `VERIFY_EMAIL` and `VERIFY_PASSWORD`; otherwise sign in through the window. Headers and cookies are never recorded, and secret-looking URL values and console text are redacted.

   `--video` records the page as an MP4 with no audio track (needs `ffmpeg`). Filming starts after `--login`, so always use `--login` to keep the sign-in out of the video. `--blur` takes a CSS selector list and blurs what matches on every page for the whole recording; point it at whatever shows real names, emails and figures in the local database (for example `table td`). Only the page is filmed: not the browser bar, the desktop, or native dialogs and file pickers, so describe those in the report.
3. Walk the flow in the Helium window with computer use (the `computer-use` skill; request access to Helium, then screenshots, clicks, typing). Look for layout, spacing, wording and states that DOM tests miss. Go through the expectations in order and pause about two seconds on each result, so the video shows it clearly. Keep the walk short; it is one continuous video that a person will watch. If computer use is not available, drive the page with Playwright over the same debug port; if that fails too, say so in the report and do not claim the visual check was done; the network and console part still stands.
4. Stop recording: `touch /tmp/fxp-verify.json.stop` (or let `--seconds` run out). The helper writes the JSON, quits its Helium and deletes the profile. Confirm the lines `Wrote /tmp/fxp-qa.mp4 (... no audio)` and `Helium stopped, profile deleted.` and that no `helium-verify-*` folder is left in the temp dir.
5. Read `/tmp/fxp-verify.json`: `summary`, then every `network` entry with a `failure` or a status of 400 or more, every `console` entry of type `error` or `warning`, and all `pageErrors`. Redirects (307) on the way to `/login` are normal. Then watch the video: `mkdir /tmp/fxp-qa-frames && ffmpeg -v error -i /tmp/fxp-qa.mp4 -vf fps=1/2 /tmp/fxp-qa-frames/%04d.jpg` gives one frame per two seconds (frame `n` is at about `(n-1)*2` seconds). Read every frame. Note the time each expectation is shown, and check that nothing unblurred shows a real name, email, figure, token or credential. If one does, delete the video and record again with a wider `--blur`. Delete the frames afterwards.
6. Stop the dev server if you started it.
7. Post the report on the PR: find it with `gh pr view --json number,url -q .number` (current branch); if the user gave a PR number, use that. Write the report to a temp file and run `gh pr comment <number> --body-file <file>`. Before posting, check the text holds no token, cookie, header, `.env` value or credential; always upload the video (see below). If the branch has no PR, print the report and the local video path and say none was posted; do not create a PR, and keep the video for the user. Delete the JSON and the temp file afterwards.
8. Upload the video, always, once step 5 has passed it. It goes on the `qa-videos` branch through the API, which does not run the pre-push hook and leaves the PR branch alone (create the branch from `main` once with `gh api -X POST repos/<owner>/<repo>/git/refs -f ref=refs/heads/qa-videos -f sha=<main sha>`). The body goes in a file because a video is too long for a command argument. Give each run a new file name, as the API refuses to overwrite without the old file's SHA. If the video is over 40 MB, record a shorter walk.

   ```sh
   { printf '{"message":"QA video for PR <number>","branch":"qa-videos","content":"'; base64 < /tmp/fxp-qa.mp4 | tr -d '\n'; printf '"}'; } > /tmp/fxp-qa-upload.json
   gh api -X PUT repos/<owner>/<repo>/contents/pr-<number>/<date-time>-<slug>.mp4 --input /tmp/fxp-qa-upload.json
   ```

   Post a second PR comment headed `### fxp-qa demo video`: `[Watch the demo video](https://github.com/<owner>/<repo>/blob/qa-videos/pr-<number>/<file>.mp4?raw=true)`, then one line per expectation with its time, like `0:12 Invite dialog in dark mode`. GitHub shows a player inside a comment only for files dragged in by hand, so this is a link; do not use image syntax. Delete `/tmp/fxp-qa.mp4` and the upload file afterwards. Older PRs keep their images on the `verify-screenshots` branch; leave that branch as it is.

## Report format

Print it, and post the same text on the PR (step 7). Start the comment with the heading `### fxp-qa report`.

```
Verify: <what was checked>   Branch: <name>   Date: <date>
Steps: numbered, what was done and seen
Demo video: what it shows, no audio (uploaded in step 8)
Failed or 4xx/5xx requests: method, URL (redacted), status or failure; "none" if none
Console errors and warnings: type, text; page errors; "none" if none
Expectations: one line each, PASS or FAIL with the evidence and the video time
Not checked: anything skipped and why
```

Keep it factual: say what was seen, not what should be changed.
