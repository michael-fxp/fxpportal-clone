---
name: fxp-shell-perf-verify
description: Verify epic #535 (portal shell under 1 second) and its last slice #551 on production or staging. Reads the web_vitals table (columns, 7-day window, p75 FCP and CLS for each of the 10 pages), checks Server-Timing, and can run perf:baseline with test accounts for the after-table. Prints a pass/fail table and Markdown for the epic comment. Use when asked to verify #535 or #551, check the 7-day done window, or post the after-tables. Read-only.
---

# fxp-shell-perf-verify

Rerunnable and read-only. A row is PASS only when the run saw the value. A SKIP is never a pass.

Files:

- `verify.mjs`: the run. It reads D1 through `wrangler d1 execute --remote --json` (SELECT and PRAGMA only, enforced by `isReadOnlySql`). Optionally it runs `pnpm perf:baseline` with `--measure`.
- `lib.mjs`: the targets, the read guard, `p75`, the check rows (`checks`), the verdict and the report.
- `selftest.mjs`: the controls. Each check fails on the state it exists to catch. Run `node selftest.mjs` after you change a check.

Run from the repo root with Node 22, after `pnpm install`. Export `TMPDIR=/Volumes/external-ssd/tmp/` (wrangler and Playwright write there). `pnpm --filter @fxp/portal exec playwright install chromium` once for `--measure`.

## 1. Get the operator's inputs

- `wrangler login` with read access to `portal-db-production` (or `portal-db-staging`).
- For `--measure` on production: a **test** admin and a **test** player. Never use a real account. Ask with `request_secret`, `delivery: "file"`, 4 fields (staff email, staff password, player email, player password). Pass the file paths. Never print or log their contents.
- `--player-id`: the test player's contact id, for `/players/[id]`. Find it read-only with `SELECT contact_id FROM player_contacts WHERE lower(email) = lower('<test player email>')`. Do not print the email.
- Staging: its seed accounts (`seed-*@example.test`, `STAGING_SEED_PASSWORD`) are the default. When staging holds a production copy, those accounts are gone, and sign-in fails with 401. Then pass the test logins as for production.

## 2. Run

```sh
node .agent/skills/fxp-shell-perf-verify/verify.mjs                                   # production, read-only: web_vitals and signed-out Server-Timing
node .agent/skills/fxp-shell-perf-verify/verify.mjs --measure \
  --staff-email-file F --staff-password-file F --player-email-file F --player-password-file F --player-id ID   # adds the perf:baseline after-table
node .agent/skills/fxp-shell-perf-verify/verify.mjs --target staging --perf-json apps/portal/e2e/artifacts/perf/<file>.json   # reuse a run
```

Options: `--since ISO` sets the start of the 7-day window. The default is the oldest web_vitals row, which is when the slices reached the target. `--min-samples N` (default 5) is the fewest page loads a page needs before its p75 counts. `--out DIR` sets the output folder.

Exit code: 0 PASS, 1 FAIL, 2 INCOMPLETE (a SKIP), 3 usage or run error. The output folder (default `$TMPDIR/fxp-e535-verify/<target>-<time>`) holds `report.md` and `report.json`. perf:baseline keeps its raw runs in `apps/portal/e2e/artifacts/perf/`. Nothing to clean up: the skill writes no data. The only writes are the portal's own: perf:baseline signs in once per account (a session row), and its runs never reach `web_vitals`.

## 3. What each row checks

| Row | AC of #535 | PASS when |
|---|---|---|
| `ac11-columns` | 11 | `web_vitals` has exactly id, route, metric, value, recorded_at (no user, account or session id) |
| `ac11-arrive` | 11 | rows exist in the window |
| `ac11-total-anonymous` | 11 | a signed-out `/players` response (the 307 to /login) has `Server-Timing: total` |
| `ac11-gate-total` | 11 | every signed-in perf:baseline page load has `gate` and `total` |
| `ac5-script-<page>` | 5 | perf:baseline p75 CLS < 0.1 (FCP shown for information) |
| `ac12-window` | 12 | 7 days have passed since the window start |
| `ac12-<page>` | 12 | at least `--min-samples` loads, p75 FCP < 1000 ms and p75 CLS < 0.1 |

## 4. Not covered

- Only full page loads report web-vitals (`src/components/web-vitals-reporter.tsx`). In-app navigation sends nothing, so a page that people reach by clicking can stay at 0 samples. That row stays SKIP and the verdict INCOMPLETE.
- `total;dur=0` on a signed-out response is normal. A Worker clock advances only on I/O.
- AC 1–4 and 6–10 are proven by the slices' `/fxp-qa` evidence (#548, #550, #559, #560, #561), not here.

## 5. Report

Paste `report.md` in a comment on #535 (and #551), with the before table from the epic's first comment and links to each slice's `/fxp-qa` evidence. Under the table, list each FAIL, and for each SKIP say what turns it into PASS or FAIL. #551 closes only on a PASS verdict over a complete window.
