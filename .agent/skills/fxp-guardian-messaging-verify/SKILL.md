---
name: fxp-guardian-messaging-verify
description: Verify epic #606 (Guardian Portal and Portal Messaging) on staging like a user. Checks the acceptance criteria of #605 (guardian portal), #604 (Player and Guardian badges) and #438 (support through Portal Messages), takes screenshots and prints a pass/fail table and JSON for a PR comment. Use when asked to verify #606, #605, #604 or #438 on staging. Never touches production.
---

# fxp-guardian-messaging-verify

Rerunnable. Before the epic is on staging, every behaviour row is FAIL ("not deployed") and the harness rows are SKIP. A row turns PASS only when a run saw the behaviour.

Files:

- `verify.mjs`: the run. Read-only checks first, then the scenario (it writes test data, only with `--yes`).
- `lib.mjs`: the guard, the check catalog (`CHECKS`, one row for each acceptance criterion), the gate, the report.
- `fixtures.mts`: the test players' SQL, made from the payment-flow seed (`apps/portal/src/server/payment-flow-seed.ts`). Run by `verify.mjs` through tsx.
- `selftest.mjs`: the controls. Run it after you change a check: `node selftest.mjs` (fast) or `node selftest.mjs --d1` (also applies the fixture and cleanup SQL to a throwaway local D1, about two minutes).

Run from the repo root with Node 22. Run `pnpm install` first: the scripts load Playwright, tsx and wrangler from `apps/portal`.

## 1. Get the operator's inputs

- `wrangler login` with access to `portal-db-staging`.
- Staff credentials of an active admin on staging. Ask with the secret prompt (`request_secret`, `delivery: "file"`, one field for the email and one for the password). Pass the file paths. Never print or log their contents.

## 2. Run

```sh
mise exec node@22.13.0 -- node .agent/skills/fxp-guardian-messaging-verify/verify.mjs                       # read-only: smoke, refusal, what is deployed
mise exec node@22.13.0 -- node .agent/skills/fxp-guardian-messaging-verify/verify.mjs \
  --staff-email-file <file> --staff-password-file <file>                                                     # adds the staff read check (#604 AC5)
mise exec node@22.13.0 -- node .agent/skills/fxp-guardian-messaging-verify/verify.mjs \
  --staff-email-file <file> --staff-password-file <file> --yes [--only 605,604,438] [--out DIR] [--headed]   # the full scenario
```

Exit code: 0 PASS, 1 FAIL, 2 INCOMPLETE (a SKIP), 3 refused or usage error. The output folder (default `$TMPDIR/fxp-e606-verify/<time>`) holds `report.md`, `report.json` and `shots/`.

## 3. What it does on staging

- Staging only. The script refuses any argument that names production and any URL that is not `https://portal-staging.futxperform1.workers.dev`. D1 calls go to `portal-db-staging --env staging --remote`. Reads accept SELECT, WITH and PRAGMA only.
- Deployment: #605 is on staging when `POST /api/parent/active-child` answers 401/403 (404 before) and migration 0120 is applied. #604 needs 0121, #438 needs 0122.
- Test data (with `--yes`), all prefixed `e606verify` and mailed only to `delivered+e606verify-*@resend.dev`:
  - Players `e606verify-alex` and `e606verify-blair` (funds received) and `e606verify-casey` (payment gate). Made once by SQL from the payment-flow seed shapes and reused. Each run sets a new random password, kept in memory only.
  - Player `e606verify-dana` (Terms and first payment open, seed state `terms`). The guardian sends her proof and Terms, so every run deletes her (rows and files) and makes her again.
  - The guardian `delivered+e606verify-guardian@resend.dev` ("E606 Verify Guardian"). Staff **Invite parent** (`POST /api/approvals/<id>/login`) makes it. The script reads the stored set-password link from `payment_plans.parent_invite_link` and sets the password on the real set-password page. A rerun reuses it.
  - #605 AC4 has one row per guardian action, each through the API its page calls with the `x-fxp-child` header. Each row checks the stored row: the target is the child and the actor is the guardian (AC5).
    - Before the actions, the run deletes Alex's CV, video and opportunity requests (rows and R2 files) from an earlier run.
    - Check-in: the run opens today's cycle for Alex (one `checkins` row, the shape the 15-minute cron writes; no app path opens one on demand).
    - CV: Create CV, a generated one-page PDF upload (prefill), a 1x1 PNG photo, the answers, Send to team. Then staff upload a generated PDF (Sent to Player) and the guardian approves it.
    - Footage: the filming guide tick when the gate is on, 2 PNG photos and a tiny MP4 head uploaded as files, then the footage form. To approve, the run moves the video to Player review by SQL (the editor's final cut is staff work), then the guardian approves.
    - Opportunity: the newest open staging opportunity (read only). The run sets Alex's level, position, passport, age and live time to fit it. Staff mark it Sent to club and Club responded, then the guardian declines (Not interested).
    - Payment: staff Invite parent links Dana; the guardian sends a PNG proof with the "I sent it" tick (it accepts the Terms). The run then unlinks Dana.
  - The run ends with the guardian unlinked from both children (AC3). The next run links them again with Invite parent.
- `support_messaging`: the #438 part turns it on, then off, then restores the value from before the run. If the restore fails, the row says RESTORE BY HAND with the value.
- Staging holds a copy of production. The script masks every list row on staff pages that is not test data. The #604 AC5 check reads a real thread and reports counts only, with no screenshot.
- Files: the CV, photo, footage and proof files go to the staging bucket `portal-files-staging`, under folders named by the test contact or submission. Wrangler cannot list objects, so the script lists them with the Cloudflare API and wrangler's login (`wrangler auth token`, held in memory). It deletes only keys that hold `e606verify`.
- Remove the test data, rows and files: `node verify.mjs cleanup` (dry run), then `node verify.mjs cleanup --yes`. A remote `wrangler d1 execute --file` does not defer foreign keys, so the cleanup SQL reads the foreign keys and deletes children before parents (a row that points at test data through another row goes too).

## 4. Not covered

- #605 AC4 uses the APIs the pages call, not clicks, for the CV, footage, opportunity and payment actions (the message is sent from the page). The screenshots show each page after the action.
- The CV PDF upload (prefill) stores no actor: the product keeps only the file, with the child's account in its metadata. The CV moves around it name the guardian.
- The video's editing (assign, final cut, admin check) is not driven: the run moves the video to Player review by SQL.
- Membership upgrades and Documents (#605 decision 2) have no row.
- #605 AC7 and #604 AC6 do not check the email side (no mail log). Staging mail goes only to Resend's test inbox.
- #438's email footer change is out (decision E2). The staff nudge email runs on the 15-minute cron and is not checked.

## 5. Report

Paste `report.md` into the PR comment and attach the screenshots with `gh pr comment <n> --body-file report.md --attach shots/<file> ...` (the `/fxp-qa` evidence steps). Open each screenshot before you post it. Under the table, list each FAIL with its issue, and say for each SKIP what turns it into PASS or FAIL. Never report a SKIP as a pass. The epic is verified only when the verdict is PASS and the by-hand items are checked.
