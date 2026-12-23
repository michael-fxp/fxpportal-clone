---
name: fxp-738-verify
description: Verify issue #738 (alert submitting closer when a player or linked parent/guardian opens the payment screen and has not paid after 15 minutes) like a user, on a local server or on staging. Drives AC1 through AC9 with real cron runs, D1 readback, local mail capture, and a real closer browser walk with 2x screenshots and an AC pass/fail matrix. Use when asked to verify #738.
---

# fxp-738-verify

Reusable verification skill for GitHub issue #738. Read-only by default: without `--yes` nothing is written, the read checks run, and scenario checks report `SKIP`. Production URLs, production environment variables, and `DOTENV_PRIVATE_KEY_PRODUCTION` are refused with exit code 3 before anything runs.

## Files

- `verify.mjs`: main entry point (arguments, production guard, local server lifecycle, seed, cron trigger, AC1–AC9 assertions, 2x evidence screenshots, report, guaranteed cleanup).
- `lib.mjs`: pure guard, `CHECKS` catalog (AC1–AC9 + harness rows), gating, verdict math, allow-list, and markdown matrix renderer.
- `harness.mjs`: D1 runner (`wrangler d1 execute`), staging `ghl_staging_writes` guard, local `dev-no-key.sh` server manager, Playwright 2x sessions, Ardia `FXP QA` evidence shooter (with automatic Playwright headless fallback), and unit-test runner.
- `fixtures.mts`: throwaway `e738verify-*` SQL generator (run via `tsx` from `apps/portal`).
- `cleanup.mjs`: foreign-key-ordered cleanup SQL for every `e738verify-*` row.
- `page-scripts.mjs`: in-page PII blur helper (blurs non-`e738verify` rows, emails, and phones before screenshots).

## Launch and run locally

Ensure dependencies are installed (`pnpm install`) and Node 22 is on `PATH`. Then run from the repo root:

```sh
node .agent/skills/fxp-738-verify/verify.mjs --target local --yes --out /tmp/fxp-738-local
```

What local launch does:

1. Applies local D1 migrations (`pnpm --filter @fxp/portal db:migrate:local`).
2. Starts an isolated dev server via `.agent/skills/fxp-qa/scripts/dev-no-key.sh` on `--port` (default `3108`) with `GHL_READ_ONLY=true`, `GHL_API_BASE=http://127.0.0.1:9`, `MAIL_CAPTURE=text`, `FX_FAKE_RATES=on`, and a random `SYNC_CRON_SECRET`. Refuses to run if the port is already occupied or if `.env.keys` / `DOTENV_PRIVATE_KEY*` is present.
3. Seeds `e738verify-*` records into `portal-db-local`, invokes the real `POST /api/payment-flow/cron` route with `x-fxp-cron`, runs a second sequential + two concurrent cron calls (AC5), drives the closer UI walk (AC8), runs the #738 unit tests (AC9), removes all seeded rows, and stops the server process group it started.
4. Preserves `--out <DIR>/report.md`, `report.json`, and `shots/*.png` after cleanup.

## Doctor (read-only check)

Run without `--yes` to verify target health, production refusal, and deployed portal version without writing anything:

```sh
node .agent/skills/fxp-738-verify/verify.mjs --target local
node .agent/skills/fxp-738-verify/verify.mjs --target staging
```

## Run on staging

Staging checks require `wrangler login` access to `portal-db-staging` and `STAGING_SYNC_CRON_SECRET` (or `--cron-secret-file <path>`) to invoke `POST /api/payment-flow/cron`. The secret is stripped from `process.env` immediately so no child process inherits it.

```sh
node .agent/skills/fxp-738-verify/verify.mjs --target staging --yes --out /tmp/fxp-738-staging
```

Staging safety guarantees:

- Refuses production URLs, production env vars, or `DOTENV_PRIVATE_KEY_PRODUCTION` (exit 3).
- Checks `portal_settings` for `ghl_staging_writes` before any seed or write; exits 3 if enabled.
- Uses synthetic `e738verify-*@example.test` accounts on staging so the portal's mail guard refuses every outbound email (zero live Resend or GHL writes).
- Never backdates or modifies staging's `mail:launch:flag-payment-screen` rollout cutoff. If staging's cutoff is absent or less than 16 minutes old, cron scenario rows report `SKIP` rather than altering rollout state.

## Browser driver and evidence

- Uses **Ardia** in the **FXP QA** profile on macOS (never Personal, never `--here`, never user tabs), opening one isolated tab and closing it on exit.
- Falls back cleanly to headless Playwright Chromium when `ardia windows` exits 2, on Linux, or with `--no-ardia`.
- Captures 2x (`deviceScaleFactor: 2`) screenshots at `1440x900` (closer bell open, `/approvals/<id>` top, Activity history) and `390x844` (`/approvals/<id>`), blurring all non-`e738verify` rows, emails, and phones.
- Tracks console errors, uncaught page errors, and unexpected `>= 400` responses across every session.

## Flags and exit codes

Flags: `--target local|staging`, `--yes`, `--port <N>` (default `3108`), `--out <DIR>`, `--headed`, `--no-ardia`, `--no-unit`, `--keep-data`, `--keep-server`, `--reuse-server`, `--cron-secret-env <NAME>` (default `STAGING_SYNC_CRON_SECRET`), `--cron-secret-file <PATH>`, `--ardia-profile <NAME>` (default `FXP QA`).

Cleanup command (safe to rerun anytime):

```sh
node .agent/skills/fxp-738-verify/verify.mjs cleanup --target local --yes
node .agent/skills/fxp-738-verify/verify.mjs cleanup --target staging --yes
```

Exit codes: `0` PASS, `1` FAIL, `2` INCOMPLETE (a check skipped), `3` refused or usage error.

## Acceptance criteria matrix

| Check | Coverage |
|---|---|
| `738-ac1` | `awaiting_payment` + player `payment_screen_shown` >= 15m after `launchedAt` -> 1 closer bell notice, 1 closer email (captured locally), `/approvals/<id>` href, `flag_raised` in `plan_events` |
| `738-ac2` | Linked parent/guardian opened payment screen -> bell notice and email explicitly state parent/guardian opened the payment screen for the player |
| `738-ac3` | `payment_screen_shown` < 15m ago -> no alert and `flag:payment_screen:<id>` NOT claimed |
| `738-ac4` | `proof_uploaded`, unrejected `plan_payments`, `funds_received_at IS NOT NULL`, `card_requested`, `card_link_sent`, expired offer -> no alert |
| `738-ac5` | Sequential repeat + concurrent `POST /api/payment-flow/cron` -> `scheduled_sends` prevents duplicate bell notice, email, or `flag_raised` |
| `738-ac6` | `payment_screen_shown` earlier than `launchedAt` cutoff -> no alert and key not claimed |
| `738-ac7` | Disabled or missing submitting closer -> 0 notices/emails to admins or other closers, cron completes cleanly |
| `738-ac8` | Real browser walk as submitting closer: sign in, open bell, reload to prove persistence, follow `/approvals/<id>`, verify status (`Awaiting payment`), amount due, offer expiry, payer contact details, Activity history (`Payment screen shown` + `Flag raised`), 2x screenshots at 1440px and 390px |
| `738-ac9` | #738 unit tests + payment-flow cron tests pass locally (`--no-unit` skips) |
