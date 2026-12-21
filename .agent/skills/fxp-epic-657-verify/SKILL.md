---
name: fxp-epic-657-verify
description: Verify epic #657 (CV workflow, Approvals Review, Edit player, Onboard Player, CV link switch) like a user, on a local server or on staging. Drives every acceptance criterion of #652, #653, #654, #655, #656, #658 and #659 with real roles, proves each save after a full reload and in D1, measures the Approvals Review page height and the Edit player tab parity against the numbers from before, and prints an AC pass/fail matrix with screenshots. Use when the user says "verify #657" or asks for proof that the epic works.
---

# fxp-epic-657-verify

Rerunnable. Without `--yes` nothing is written: the read rows run and every scenario row says it was skipped. A row turns PASS only when a run saw the behaviour (the gate never answers PASS).

Files:

- `verify.mjs`: the run (arguments, guard, server, seed, scenes, report, cleanup).
- `lib.mjs`: the guard, the check catalog (`CHECKS`, one row per acceptance criterion), the gate, the allow-list of expected errors, the two measurements, the report.
- `harness.mjs`: D1 of the target, the local server, Playwright sessions, the Ardia evidence shooter, R2, the GHL stub, unit tests.
- `fixtures.mts`: the throwaway data as SQL (run through tsx). `cleanup.mjs`: the delete statements. `page-scripts.mjs`: functions that run inside a page (blur, measure).
- `scenarios/`: `658.mjs`, `659.mjs`, `cv.mjs` (#653, #654, #655), `656.mjs`, `652.mjs`.
- `selftest.mjs`: the controls. Run it after you change a check: `node selftest.mjs` (fast, no server) or `node selftest.mjs --browser` (also runs the page scripts in headless Chromium).

Run from the repo root with Node 22 and `export TMPDIR=/Volumes/external-ssd/tmp/` on this Mac (wrangler and Miniflare write there). Run `pnpm install` first: the scripts load Playwright, tsx and wrangler from `apps/portal`.

## Roles and tools

- **Assertions: Playwright** (role locators first: `getByRole`, `getByLabel`; the few CSS selectors left are the design system's Disclosure panel `section.ds-disclosure` and the draft CV's `.draft-cv` and `.draft-cv__facts`, which have no role or name; no test-only endpoints). One browser context for each role: admin, closer, staff (CV & Profiles and Opportunities hubs), an active player, an invited player with no password, a guardian, and unpaid players. Each context signs in once through `/api/auth/sign-in/email` (the route the login form posts to) and its cookies are reused.
- **Evidence: Ardia**, profile **FXP QA** (found by name with `ardia call profiles.list`; never the Personal profile, never `--here`, `tab active` or the user's own tabs). The tab is opened with `ardia call apply` and moved with `tabs.navigate`; it is the one tab the run closes. The tab signs in with the session cookies of a Playwright sign-in, never with a password (an Ardia script and its session record would hold it), and signs out when it closes. Shots are taken at 1440 and 390 with every email, phone number and row without the mark `E657 Verify` blurred. Ardia steps only open things (a row, a menu, a modal, Preview); they never press a save. If `ardia windows` exits 2 or with `--no-ardia`, Playwright takes the shots and the report says so.
- Results that live only in the page state of a button press (the #652 Update result) are shot by Playwright (`pageShot`), and the report's `ardiaNotes` say which.
- **Unit tests**: the last AC of each issue names unit tests; the run executes them locally (`--no-unit` skips them).

## Run on a local server

```sh
export TMPDIR=/Volumes/external-ssd/tmp/ PATH="$HOME/.local/share/mise/installs/node/22.23.3/bin:$PATH"
node .agent/skills/fxp-epic-657-verify/verify.mjs --target local --port 3104 --yes \
  --baseline-dir /Volumes/external-ssd/tmp/epic657/656 --out <DIR>
```

The run starts its own dev server through a temporary copy of `.agent/skills/fxp-qa/scripts/dev-no-key.sh` (GHL on a dead port, `GHL_READ_ONLY=true`, fake mail and payments, fake exchange rates, the generator address set to a made-up https one that Playwright answers), seeds the data, runs the scenes, removes the data and stops the server. It refuses a port someone else holds and a dotenvx key. Flags: `--only 658,659,cv,656,652` (a scene or an issue), `--keep-data`, `--keep-server`, `--reuse-server` (use a server that is already up: #652 Update then needs its own server and is skipped), `--headed`, `--port`, `--out`, `--baseline-dir` (a folder with `baseline.md` and the `before-*.png` of #656), `--no-ardia`, `--no-unit`.

Exit code: 0 PASS, 1 FAIL, 2 INCOMPLETE (a SKIP), 3 refused or usage error. The output folder holds `report.md` (the matrix and the measurements), `report.json` (also the write traces of each session, the expected errors with reasons, the Ardia logs and notes) and `shots/`.

#652 Update needs a GHL it may write to. The scene first runs everything that must hold on the read-only server (Preview, the skip reasons, the Update refusal, the roles). Then it starts a loopback GHL stub (it accepts only a PUT of a known contact), restarts the dev server on it and runs Update twice. To give that server a domain in `APP_URL` (the portal reads Worker bindings before the process environment, and `wrangler.jsonc` binds `http://localhost:3000`, a host with no dot) the run writes `apps/portal/.dev.vars` with `APP_URL=http://127.0.0.1:<port>`. It refuses to overwrite an existing file and removes its own on stop and on exit. GHL is never real in this scene.

## Run on staging

```sh
export TMPDIR=/Volumes/external-ssd/tmp/
export STAGING_SEED_PASSWORD="$(grep -m1 '^STAGING_SEED_PASSWORD=' .env | cut -d= -f2-)"   # read into the environment, never printed
node .agent/skills/fxp-epic-657-verify/verify.mjs --target staging            # read rows only: smoke, refusal, which issues are deployed
node .agent/skills/fxp-epic-657-verify/verify.mjs --target staging --yes --baseline-dir /Volumes/external-ssd/tmp/epic657/656 --out <DIR>
```

The admin is `seed-admin@example.test` (`--staging-email` changes it); its password is the environment variable `STAGING_SEED_PASSWORD` (`--staging-password-env NAME` names another; `--staff-email-file` and `--staff-password-file` read both from files made with the secret prompt). The password is never an argument and never printed. The seed admin is not a funds reviewer, so #656 (proofs, payments, card links) signs in as a throwaway `e657verify` admin with the funds reviewer and approver flags; the run makes it with a random password and removes it at the end. Needs `wrangler login` with access to `portal-db-staging` and `portal-files-staging`. The password leaves the environment as soon as the script starts, so no child process (wrangler, tsx, ardia) inherits it.

**GHL sync switch.** Staging uses the PRODUCTION GHL location. An admin can turn on the GHL sync switch there (issue #329: a `ghl_staging_writes` row in `portal_settings`), and then #659's Edit player saves would reach production GHL. The run therefore reads that row before it removes or seeds anything, at the start of every scene and right before each Edit player save: any row at all (whatever its expiry) stops the run (exit 3 at the start; later the rest is SKIP and the cleanup still runs). Ask an admin to turn the switch off first. #652's Update is pressed only when Preview says writes are refused.

- Staging only: the script refuses any argument that names production, any URL that is neither localhost nor `https://portal-staging.futxperform1.workers.dev`, and any environment variable that names production or sets `DOTENV_PRIVATE_KEY_PRODUCTION`. D1 calls go to `portal-db-staging --env staging --remote`; without `--yes` they accept SELECT, WITH and PRAGMA only.
- Deployment: each issue has the portal version that shipped it (`SHIPPED` in `lib.mjs`). An older staging fails that issue's rows as "not deployed" instead of reporting a false failure.
- #652 on staging: Preview and the refusals only (Update is refused there by design: AC5). The Update rows (AC2, AC3) are SKIP on staging. The three portal CVs have their PDFs put in `portal-files-staging` (test id in the key) and are removed with the rest.
- Mail on staging goes only to `delivered+e657verify-*@resend.dev`. The throwaway players, accounts, partners and files are prefixed `e657verify` and removed at the end (`node verify.mjs cleanup --target staging --yes` removes them if a run stopped early).

## What each issue is checked with

| Issue | Rows | How |
|---|---|---|
| #658 Onboard Player | 4 + unit | closer on `/onboarding`; unpaid players with a stored nationality at 390; staff Approvals; the fresh setup is filled and sent through the form, the stale one (a tab that still sends nationality) is posted by fetch; both read back in D1 |
| #659 Edit player | 5 + unit | admin on Player detail and the Players table; staff and closer refused; partners saved in the modal and read back after a reload and in D1; tab and field parity table |
| #653 #654 #655 CV loop | 4 + 4 + 5 + unit | an active player fills and sends the CV form; the admin sees the CV Generator link (Copy, Open, a public `/cv-photos/` photo; issue #695 replaced the token handoff; the run never opens it), uploads the PDF twice (a double click, a retry); the player asks for a change; an invited player activates through `/accept-invite`; a guardian reads the child's bell |
| #656 Approvals Review | 8 | Awaiting and Proofs records at 1440 and 390: first screen, each fact once, the five closed rows (Change plan, Adjust amount due, Issue a card link, Set a new offer expiry, Invite parent) opened with one click, the four forms other than Adjust amount due saved with D1 readback (Adjust amount due is opened and its validation checked, not saved), heights against the baseline, Phosphor only (the source-file check runs on local only) |
| #652 Switch CV links | 6 + unit | Preview, Update, Update again, no-partner-copy skip, read-only refusal, roles |

Writes are proven by a full page reload and a D1 readback (local: `wrangler d1 execute portal-db-local --local`; staging: remote queries).

## Measurements in the report

- #656 page height with every form closed at 1440 and 390, against `baseline.md` of the folder given with `--baseline-dir` (built-in numbers if none: Awaiting 5078/6907, Proofs 3502/5022). AC4 holds when the Awaiting page is at most half. The seeded records are made from the payment-flow seed and carry the letter fields of `payments:seed` so the content is the baseline's, but the exact numbers still differ a little: read the ratio as indicative.
- #656 duplicate facts (offer expiry, package, reference, amount due: elements whose text is the fact) and what sits above the fold.
- #659 tab and field parity between Player detail and the Edit player modal, before (84 editable rows, 64 in the same-named tab, 20 elsewhere) and after.

## Clean-run rule

Every session counts console errors, page errors, failed requests and responses of 400 or more. Each must be on the allow-list in `lib.mjs` with a reason and a scene, or the row fails its "clean" part. An answered write whose body the browser dropped when the page moved on is `cut after 200` (the write happened; the scene proves it by D1) and is expected; a write that got no answer is never expected. Entries marked local are the dev server's (a lazy chunk 404, the web-vitals beacon).

## Preconditions made by SQL (the report says so)

The accounts and their passwords, the plan players' payment plans (from the payment-flow seed, renamed) with the Awaiting letter fields, the guardian link, the invited player's activation link (an `invitations` row and an `invite` token whose hash is stored), the CV players' contacts and submissions, the Edit player contact copies and partners, a price list for the closer, the five #652 players (approved CVs, Drive links), and on local the GHL field list and payment settings. Each check then goes through the real pages and routes.

## Cleanup

The run removes every row that holds a test id (children before parents, accounts last) and, on staging, every R2 object under the test folders. Locally the CV files it stored through the app stay in `apps/portal/.wrangler/state` except those named in `player_cvs` (local R2 has no listing). `--keep-data` leaves the rows for a look; `node verify.mjs cleanup --target local|staging [--yes]` removes them (a dry run without `--yes`).
