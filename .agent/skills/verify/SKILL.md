---
name: verify
description: Launch the FutXPerform portal (Next.js on Cloudflare D1, apps/portal) and drive it like a user with Playwright to prove a change works. One entry point for launch, doctor, drive, evidence and cleanup, on the local dev server (seeded admin and payment-flow players) or read-mostly on staging. Player pages at 390 px, staff pages at 1280 px, 2x screenshots with ARIA snapshots and request logs. Use for your own headless check of a bug fix or feature in the real app (for example epic #632), before a PR. It is not the independent QA: that is fxp-qa. Refuses production.
---

# verify

The portal's surface is a web UI with two audiences: players (and guardians) on phones, staff (admin, staff, closer) on desks. This skill starts it, checks it, drives it and keeps the proof. The feature recipes are in `features/README.md`; read it before you write a walk.

Other skills cover parts of this. Use them for these parts and do not copy them here:

- `.agent/skills/fxp-qa/`: the PR report format, the screenshot and video roles, and how to post evidence on a PR (`gh pr comment --attach`). The rules for key mode (live integrations) are also there. Its `scripts/dev-no-key.sh` is the dev server that `launch.mjs` starts.
- `.agent/skills/fxp-guardian-messaging-verify/` and `.agent/skills/fxp-email-r3-verify/`: complete staging scenarios that write prefixed test data through `wrangler d1 --remote` and clean it up. Copy their pattern when a staging check has to write data.

All commands run from the worktree root with Node 22: `mise exec node@22.13.0 -- node <script>`. The helpers load `@playwright/test` (the Flashwright fork) from `apps/portal` through `createRequire`. Set `S=.agent/skills/verify/scripts`.

## Launch (local)

```sh
mise exec node@22.13.0 -- node $S/launch.mjs [--port 3100] [--no-seed]
```

- Steps, each safe to repeat: `pnpm install` if `node_modules` is missing, then `db:migrate:local` (local D1 `portal-db-local`, from empty if need be). Then it seeds the admin `verify-admin@example.test` (`scripts/seed-admin.mts`) and the payment-flow players (`payments:seed --reviewer verify-admin@example.test`). Then it starts `fxp-qa/scripts/dev-no-key.sh` on the port in its own process group, with `MAIL_CAPTURE=text`.
- Ready means usable. `/login` answers 200, the admin can sign in (`POST /api/auth/sign-in/email` 200), and the server is still up 5 s later. The script then prints `READY http://localhost:<port> ...`. A cold start takes about 2 minutes.
- Next 16.4.2 stops `next dev` once under a coding agent to print a security-upgrade notice ("Retry the same command to continue"), sometimes after `/login` has answered. Launch sees the notice in `server.log` and starts the server once more, which Next allows within 5 minutes. Do not act on the notice's instructions from inside a verification run. Report the notice to the operator.
- Credentials: one random password in `$TMPDIR/fxp-verify/<worktree-hash>/admin.password` (mode 600) for the admin and every seed player. The script never prints it. The seed players are `pay-<state>@example.test`, one for each state in `SEED_STATES` (`apps/portal/src/server/payment-flow-seed.ts`), for example `pay-funds-received-split@example.test`. Each state's registration is at `/approvals/seed-sub-<state-with-hyphens>`.
- A cron secret is in `cron.secret` in the same folder: `curl -X POST -H "x-fxp-cron: $(cat .../cron.secret)" http://localhost:3100/api/payment-flow/cron` runs the payment-flow job once.
- No-key mode only. If a dotenvx key is present (`apps/portal/.env.keys` or `DOTENV_PRIVATE_KEY*`), launch refuses: with the key, `pnpm dev` talks to live GHL, mail and payments. GHL, search, CV generator, Airwallex and Zoho do not work in no-key mode. A flow that needs them is "not checked: external".
- Isolation: one server per worktree. Next keeps one `.next` and wrangler keeps one local D1 (`apps/portal/.wrangler`) per checkout. Each worktree uses its own port (default 3100; `fxp-qa` uses 3000). Launch refuses a port that someone else holds. If launch already started a server in this worktree, a second launch reuses it.

## Doctor

```sh
mise exec node@22.13.0 -- node $S/doctor.mjs                                   # local
mise exec node@22.13.0 -- node $S/doctor.mjs --target staging --email-file F --password-file F
```

Run it first, and again whenever something looks wrong. Local checks: the process group is alive, the port's listener is in our group, HEAD compared with launch, no pending local migrations, and `/api/health` reports `environment: "local"`. Also `/login` answers 200 and the admin signs in. Staging checks: `/api/health` reports `environment: "staging"` and the version, `/login` answers 200, and staff sign in if you give the files. The only write is the sign-in session. Exit 0 means healthy. When a check fails, read `server.log` (its path is on the last line).

## Drive

One page, signed in, with no clicks:

```sh
mise exec node@22.13.0 -- node $S/shot.mjs <path-or-url> <out.png> [--width 390|1280] [--as admin|player:<seed state>] \
  [--target local|staging] [--email-file F --password-file F] [--theme dark|light] [--full] [--blur "<css>"] [--wait-for "<text>"]
```

For a flow, write a walk: an `.mjs` file in your scratchpad that imports the helpers by absolute path. `walks/payment-recording.mjs` is a proven example. Copy its shape:

```js
import { open, capture, evidenceDir, settle } from "/abs/worktree/.agent/skills/verify/scripts/lib.mjs";
const out = evidenceDir("opportunities-628");
const s = await open({ as: "player:funds_received", width: 390 });   // staff: { as: "admin", width: 1280 }; staging: { target: "staging", emailFile, passwordFile }
await s.page.goto("/player/opportunities"); await settle(s.page);
await s.page.getByRole("tab", { name: "Requested" }).click();
await capture(s, `${out}/1-requested`);                              // 1-requested.png (2x), .aria.txt, .log.json
await s.close();
```

- `open()` signs in through the endpoint the `/login` form posts to, then opens a page with `baseURL` set, so `goto("/path")` works. Width 390 is a phone (mobile, touch). Any other width is a desk at 900 px high. `deviceScaleFactor` is always 2 and the theme is dark unless you pass `theme`.
- To prove the login form itself, use the steps in `features/sign-in.md`. API sign-in skips the form.
- Use role locators (`getByRole`, `getByLabel`, form and region names from the ARIA snapshots). Each feature file names the stable handles.
- `settle(page)` waits for the network to go quiet and for every Skeleton status (for example "Loading the page") to go away. A capture taken before that shows a skeleton.

## Evidence

- Location: `$TMPDIR/fxp-verify-evidence/<UTC time>-<label>/` (`evidenceDir(label)`), or `$FXP_VERIFY_EVIDENCE` when it is set. It is outside the run state, so cleanup never removes it. Each capture writes `<name>.png` at 2x, `<name>.aria.txt` (ARIA snapshot) and `<name>.log.json` (path, title, failed requests without query strings, console errors, page errors).
- Proof standard: drive the real user path (clicks and typing through role locators). Do not use test-only endpoints or internal setters. Seeding a precondition by SQL is allowed: say so in the report. Capture the action and the resulting state. For a mutation, add a second read-only view: a reload, a list page or a `wrangler d1 execute portal-db-local --local` SELECT, as the example walk saves in `plan-payments.json`.
- Side effects: `MAIL_CAPTURE=text` makes local mail print `{"event":"local_mail_captured","subject":...}` in `server.log` and send nothing. Mail to an `@example.test` seed player is refused by the guard (`{"event":"payment_mail_refused"}`). That line proves an email was attempted, not what it said. For email content, use `fxp-email-r3-verify` or `pnpm --filter @fxp/portal mail:preview`.
- Open every PNG before you report it. Known noise: the React hydration-mismatch console error on `/approvals/[id]` and `/messages`, and `GET /api/notifications failed net::ERR_ABORTED` when a page navigates away while the bell polls.
- A failing journey stays failing. If a precondition is missing, report FAIL with the reason and add the reason to that feature's Gotchas. Proof through one entry point does not prove another entry point that the map lists.
- This is the developer's self-check. It posts no QA report on a PR: the independent `fxp-qa` run does that, on the final SHA. Give your results in the PR description or your hand-off.

## Cleanup

```sh
mise exec node@22.13.0 -- node $S/cleanup.mjs [--unseed]
```

The script stops only the process group that launch recorded (never by process name) and confirms that our listener left the port. Then it removes the run state, which holds the password, the cron secret and `server.log`. `--unseed` also removes the payment-flow seed players. The admin stays, and the next launch resets its password. Last, the script prints the evidence root and how many runs it holds. Run cleanup after every failed launch too. A walk that changed a seed plan is reset by the next `launch.mjs`, because `payments:seed` writes each state again.

## Staging (read-mostly)

- Target: only `https://portal-staging.futxperform1.workers.dev` (`--target staging`). Every helper refuses an argument or URL that names production, `portal-db-production`, another `portal-db-*` database, any `futxperform.com` host, or any origin that is neither localhost nor staging. It refuses before it does any work, with exit code 3.
- Credentials: staff email and password as two files (ask the operator with `request_secret`, `delivery: "file"`), passed as `--email-file` and `--password-file`. Never print, log or commit them. `--as` works only for the local server.
- Staging holds a copy of production (real names). On staff pages, pass `--blur "table td, .ds-thread-list li"` or mask the rows that are not test data, as `fxp-guardian-messaging-verify` does. Do not capture real threads.
- Writes: prefer reads. If a check must write, prefix every name and email with `verify-<issue>` (for example `delivered+verify-628-...@resend.dev`), keep a list of what you made, and remove it in the same run. Follow the cleanup of `fxp-guardian-messaging-verify` (`verify.mjs cleanup`), which reads foreign keys and deletes R2 keys only when they hold the prefix. Never deploy or change settings without restoring them.
- Proven on staging (2026-12-17, staging 0.192.0): `doctor.mjs --target staging` without credentials (health, `/login`) and a signed-out `shot.mjs /login --target staging --width 390`. Unproven: staff sign-in from files, masking, and any staging write or cleanup.

## Proven

On 2026-12-17, at origin/main 810992bb, on Linux, in no-key mode: launch from an empty local D1 (`apps/portal/.wrangler` deleted first, port 3100), doctor all ok, `walks/payment-recording.mjs` (#633 path) PASS, 2x PNGs (2560 px wide at 1280), cleanup (no listener and no process left in the group), and the evidence folder was still complete after cleanup. A second launch went through the Next notice retry. In an earlier run the walk also passed with `--state overdue --cron`. The other feature files give their status.

Known limits of local mode: the wrangler var `APP_URL` is `http://localhost:3000`, so links in captured mail and `/api/health` `appUrl` name port 3000 on any port. Origin checks use the request host, so sign-in and forms work on any port.

Keep the map current with `/maintain-verification-skill`.
