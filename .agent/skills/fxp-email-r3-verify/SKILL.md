---
name: fxp-email-r3-verify
description: Prove the R3.1 portal emails revision (epic #587) passes every Section 3 rule and every Section 9 acceptance check. Checks a rendered email preview bundle (a local folder or a Netlify URL, attached PDFs included) and staging (read-only D1 checks, plus scripted scenarios the operator runs). Use when asked to verify R3, check the R3 preview site, or sign off R3 on staging. Never touches production.
---

# fxp-email-r3-verify

Rerunnable. Run it before the work lands and it reports the failures that remain. It passes when the work is done.

Files in this folder:

- `check-bundle.mjs`: checks a preview bundle. Plain Node 22, no new dependencies.
- `check-staging.mjs`: runs `read` (read-only D1 checks), `scenario <name|all>` (writes test data, only with `--yes`) or `cleanup` (removes that test data, only with `--yes`).
- `fixtures.mts`: the `r3verify-*` test players for `scenario --fixtures`, built from the payment-flow seed shapes.
- `selftest.mjs`: the controls. A synthetic R3.1 bundle must PASS, and each of 33 seeded mistakes must turn its own check to FAIL. One more control builds every test player. Run it after you change a check.

Run all commands from the repo root with Node 22 (`mise exec node@22.13.0 -- ...`). Run `pnpm install` first, because the scripts load Playwright, pdf-lib and wrangler from `apps/portal`.

## 1. Bundle

```sh
MAIL_PREVIEW_DIR=/tmp/r3-preview pnpm --filter @fxp/portal mail:preview   # or use the P4 generator's output
node .agent/skills/fxp-email-r3-verify/check-bundle.mjs /tmp/r3-preview --json /tmp/r3-bundle.json
node .agent/skills/fxp-email-r3-verify/check-bundle.mjs https://<site>.netlify.app
```

`mail:preview` rewrites `docs/email/fxp-email-template.html`. Restore it with `git checkout docs/email/fxp-email-template.html` unless you changed the template.

The exit code is 0 for PASS, 1 for FAIL, 2 for INCOMPLETE (a check could not run) and 3 for a usage error or a refused production source.

### Bundle contract (what the P4 preview generator writes)

```json
{ "version": 1,
  "sample": { "clubNames": ["Hammarby IF"] },
  "emails": [
    { "id": "02-acceptance-letter-split", "file": "02-acceptance-letter-split.html", "to": "player",
      "subject": "Christian, your FUTXPERFORM Acceptance Letter", "off": false,
      "attachments": [{ "name": "FUTXPERFORM-Acceptance-Letter.pdf", "file": "attachments/02-acceptance-letter-split/letter.pdf" }] } ] }
```

- `manifest.json` sits at the bundle root. Each email also has `<id>.html` and `<id>.txt`. The `.txt` file starts with `Subject: ...` and an empty line, as `mail:preview` writes it.
- `to` is one of `player`, `parent`, `payer`, `staff` or `partner`. Only `player`, `parent` and `payer` emails are audited. The script skips staff emails (`x-reviewer-*`, `x-staff-flag-*`, 31 to 34) and `z-*` hostile-input fixtures.
- `off: true` marks a template that stays switched off (13 card link request, x-welcome-pack, x-welcome-pack-parent). The script does not audit it, and it counts as not sent.
- Use the ids of `MAIL_SAMPLES`. Name split variants with `split` in the id: `20-cv-approved-split`, `22-video-ready-split` (one for each of the three 22 variants), `x-onboard-reminder-split`.
- `sample.clubNames` lists the club names in the sample data. The opportunity emails must not contain them.
- When `manifest.json` is missing, the script reads `*.html` and `*.txt` files. It takes the audience from `mail:preview`'s `index.html`, or from the file name. Attachments are then unknown, so the PDF and Welcome Pack attachment checks are SKIP, never PASS. On an image-only gallery (the reviewed 16/12 site) the script checks subjects only. Every body check is SKIP.

PDF text comes from `pdftotext` (poppler). If `pdftotext` is not installed, the script uses `pdfjs-dist` from the design system's `react-pdf`.

### Checks

Global checks run over every audited email. The copy is the subject, the text part and the visible HTML text, with links removed.

| Id | Spec | Passes when |
|---|---|---|
| footer | 3.2 | The text part and the HTML footer are exactly the three 3.2 lines. The text part may put the Privacy Policy URL after `Privacy Policy`. |
| layout | 3.1 | The email has the logo, a gold (`#C9A050`) label right before the `<h1>`, one `<h1>`, at most one button (an `inline-block` link) and "The FUTXPERFORM Team". At most one button, because the spec keeps some emails without a button (21, 8.1 no reopen). |
| x-emails | 3.1, 6 | All 11 sendable x- emails are present (variants count, for example `x-opportunity-alert-matched`) and pass `layout` with exactly one button. |
| headline | 3.1 | The `<h1>` ends with ".". The 6-digit activation code of `x-launch-code` is the headline there (data the player copies, as `tests/email-copy-rules.test.ts` allows) and passes. |
| button-your | 3.1 | No button label has the word MY. |
| dates | 3.1 | Every date is DD/MM/YYYY. ISO dates, D/M/YY dates and month-name dates such as "Wed 2 Dec" fail. A month with a year only ("January 2028") is a window name, not a date. |
| times | 3.1 | No am/pm and no hour above 23. |
| zone-wording | 3.3 | In the same sentence after each HH:MM, a player email says "your time" and a parent or payer email says "{name}'s time ({city})". |
| no-help-example, no-closer, no-admin, no-fxp, no-locked | 3.1, 9 | The word does not occur (whole word, any case). |
| no-iana-zone | 3.3, 9 | No `Region/City` zone such as Europe/Lisbon. |
| no-dash | 3.1, 9 | No " - ", "–" or "—", and no line that starts with "- ". Hyphenated words and negative numbers pass. |
| link-lines | 4.4, 9 | 01 to 04, 06 to 08 and x-parent-set-password have the player and parent recovery line. 05 and 09 have the payer line. Any other email that mentions link expiry has the line for its audience, and never the other audience's line. No link lasts 24 or 48 hours. |
| no-passwords-line | 4.4 | "We never send passwords by email." is on 06, 07, 08 and x-parent-set-password. |
| no-club-names | 6.9 | x-opportunity-* contain no `sample.clubNames` and no club token (FC, IF, United and similar). |

**Reference codes are data, not copy.** `no-fxp` removes `FXP-` tokens that contain a digit before it checks (FXP-2EBA8E, FXP-ACC-2026-0042, FXP-invoice-INV-000123). The word "FXP" on its own still fails.

**Payer recovery line.** 4.4 says "If the link has expired, email onboarding@futxperform.com for a new one." The 09 copy in 5.3 says "If it has expired, ...". Both are accepted.

Section 9 checks on the email side, by id:

| Id | Spec | Passes when |
|---|---|---|
| split-letter-email | 4.1, 9 | 02 split and 27 player, payer and parent contain €2,600.00, and no Investment or Total of €2,500.00. |
| total-rows | 4.1 | The Total row is €2,600.00 on 02 split and €2,500.00 on 02 custom. |
| split-letter-pdf | 4.1, 9 | The letter PDF attached to each of those emails contains 2,600.00. |
| upgrade-email | 4.2, 6.2, 9 | x-package-upgraded says Two Window, €2,500.00 and "Acceptance Letter is attached", and never "stays as it was". |
| upgrade-pdf | 4.2, 9 | x-package-upgraded attaches a letter PDF with Two Window and 2,500.00, and without One Window. |
| tolerance | 4.3, 9 | Each 28 sample is over tolerance (1% of Due, at most €15) and has the currency and OUR line. A "written off" note on 16, 17 or 18 says €14.00. |
| card | 4.5, 5.4, 9 | 13 card link issued shows €2,500.00, with no €2,625.00, no 5% and no fee. 13 card link request is absent or off. |
| split-outreach | 4.7, 9 | 20, 22 and x-onboard-reminder have split variants, and each one has its "fully paid" line from 4.7. |
| checkin-final | 4.6, 6.8 | x-checkin-final (the default variant) has no "guarantee" and no "program status". |
| welcome-pack | 6.3 | 16, 17 and x-parent-set-password attach a Welcome Pack. No other email does. x-welcome-pack and x-welcome-pack-parent are absent or off. |

## 2. Staging

```sh
node .agent/skills/fxp-email-r3-verify/check-staging.mjs read --since <staging release time, ISO>
node .agent/skills/fxp-email-r3-verify/check-staging.mjs scenario all --fixtures --staff-email-file F --staff-password-file F --yes --out DIR --shots DIR/shots
node .agent/skills/fxp-email-r3-verify/check-staging.mjs read --since <staging release time, ISO>   # again: the scenarios' rows are now in the window
node .agent/skills/fxp-email-r3-verify/check-staging.mjs cleanup --yes
```

- Staging only. The script refuses any argument that names production and any URL that is not `https://portal-staging.futxperform1.workers.dev`. It queries `portal-db-staging` only, with `wrangler d1 execute ... --env staging --remote`. `read` accepts only SELECT, WITH and PRAGMA statements.
- Staging holds a copy of production data. The script prints only counts and amounts, never names, emails or bank details.
- Staging mail goes only to `delivered@resend.dev`, its `delivered+label@resend.dev` labels and `chpecson+…@gmail.com` aliases (`apps/portal/src/lib/mail-guard.ts`). The test players use `delivered+r3verify-<slot>@resend.dev`.
- Set `--since` to the staging release that carries R3. The default is the last 7 days. A row that finds nothing in the window is SKIP, because no rows prove nothing.

`read` checks:

| Id | Spec | Passes when |
|---|---|---|
| migrations | plan | Migrations 0111_r3_settings_flags, 0112_opportunity_rules and 0113_payment_written_off are applied. |
| guarantee-line | 4.6, 7.4 | `portal_settings.checkin_guarantee_line` is not "on". No row is the default, off (`src/lib/r3-settings.ts`). |
| tolerance-field | 4.3 | `plan_payments.written_off_minor` exists and every write-off in the window is EUR and at most the cap (`short_payment_tolerance_cap_minor`, default 1500). SKIP with no write-off. |
| card-price | 4.5, 9 | Every card link in the window costs the plan's full price (`fullPriceMinor`) or one of its payment amounts. |
| link-floor | 4.4, 9 | Every invite token (`auth_tokens` kind invite), invitation and payment link minted in the window lives 72 hours or more. A "Forgot password" reset (kind reset, 1 hour) is not an R3 link. |
| welcome-pack | 6.3 | No send with the subject "Your FUTXPERFORM Welcome Pack" (x-welcome-pack), and no recipient got the pack attached twice outside a staff resend. `welcome_pack_parent` is the parent's 17, not x-welcome-pack. |
| split-requests | 4.7, 9 | Unpaid split or custom players made no opportunity request. If none is found, the check is SKIP. |
| decline-storage | 7.1, 7.2 | `player_guarantee`, `opportunity_presentations` and `opportunity_declines` exist (migration 0112). |

### Scenarios (they write test data on staging)

Each scenario first checks its preconditions read-only and prints its steps. It writes nothing until you add `--yes`. Staff credentials come from files: ask the operator with the secret prompt (`request_secret`, `delivery: "file"`, one field each for email and password), pass the file paths, and never print the contents. The staff account must be an admin and a funds reviewer.

`--fixtures` makes the scenario's test players again from nothing (`fixtures.mts`: the payment-flow seed shapes under `r3verify-*`, one fresh random password per run, held in memory only), so the scenario needs no `--submission` or player credential files and a rerun starts from the same rows. `scenario all` runs every scenario in one browser: the portal allows 10 sign-ins per account per 15 minutes, so separate runs can hit a 429. `cleanup --yes` deletes every `r3verify-*` account, its rows and the two test opportunities.

| Scenario | Spec | Fixture (or flags) | Proves |
|---|---|---|---|
| `tolerance` | 4.3, 9 | tola, tolb: €2,500.00 at proof_uploaded (`--submission-a`, `--submission-b`) | €2,486.00 then Funds received: youre_in sent, `written_off_minor` 1400 EUR, no 28. €2,480.00: 28 (`small_balance`) to player and payer, admin flag `short_payment_over_tolerance`, nothing written off. |
| `card` | 4.5, 9 | card and other: awaiting payment (`--submission`, `--player-*`, `--other-player-*`) | The card link (`card_links.price_minor`) and its email are €2,500.00, no €2,625.00, 5% or fee. The card player's payment step shows €2,500.00. The other player's payment step has no card button or link. |
| `split-outreach` | 4.7, 9 | split: split plan, payment 1 in, live, Semi pro striker (`--submission`, `--player-*`, `--opportunity`) | Opportunities shows "Plan not fully paid" and a fitting role's "Request this opportunity" is disabled. The request API answers 409 "not fully paid" and writes no row. |
| `decline` | 7.2, 9 | decline: paid, live (`--player-contact`, `--player-*`, `--opportunities a,b`) | Staff Match to player twice. Tell us why (Injury and a note): the reason waits for a decision on the staff card, flag `decline_reason_review`, guarantee not ended. Decline anyway: "Ended: declined matched opportunity", `player_guarantee` ended_declined_matched, flag `matched_opportunity_declined`, both declines in `opportunity_declines` and `opportunity_response_answered`. |
| `link-expiry` | 4.4, 9 | link: invited, place held 2 days from today (`--submission`) | Staff Resend login link: the invite token lives 72 hours or more, covers the held date's end (23:59 Asia/Manila for a date-only plan) and matches its invitation row. |

The test opportunities are open, so every live staging player sees them on the All tab until `cleanup`. They are inserted by SQL, so no new-opportunity email goes out. Staff calls use the portal's own routes (`/api/approvals/<id>/plan`, `/api/approvals/<id>/login`, `/api/players/<contact>/opportunity-match`). Player screens use Playwright through `apps/portal`'s `@playwright/test`. `--shots DIR` saves a screenshot of each screen the scenarios read (test players only).

## 3. Report

Paste both tables as the scripts print them: Check, Spec, Result, Detail, then the verdict line. Under the tables, list each FAIL with its spec section and the R3 issue that owns it (#588 to #603). Name each SKIP and say what would turn it into a PASS or a FAIL. Never report a SKIP as a pass. R3 is signed off only when both the bundle and the staging verdicts are PASS.
