---
name: fxp-email-r3-verify
description: Prove the R3.1 portal emails revision (epic #587) passes every Section 3 rule and every Section 9 acceptance check. Checks a rendered email preview bundle (a local folder or a Netlify URL, attached PDFs included) and staging (read-only D1 checks, plus scripted scenarios the operator runs). Use when asked to verify R3, check the R3 preview site, or sign off R3 on staging. Never touches production.
---

# fxp-email-r3-verify

Rerunnable. Run it before the work lands and it reports the failures that remain. It passes when the work is done.

Files in this folder:

- `check-bundle.mjs`: checks a preview bundle. Plain Node 22, no new dependencies.
- `check-staging.mjs`: runs `read` (read-only D1 checks) or `scenario <name>` (writes test data, only with `--yes`).
- `selftest.mjs`: the controls. A synthetic R3.1 bundle must PASS, and each of 33 seeded mistakes must turn its own check to FAIL. Run it after you change a check.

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
node .agent/skills/fxp-email-r3-verify/check-staging.mjs scenario smoke
```

- Staging only. The script refuses any argument that names production and any URL that is not `https://portal-staging.futxperform1.workers.dev`. It queries `portal-db-staging` only, with `wrangler d1 execute ... --env staging --remote`. `read` accepts only SELECT, WITH and PRAGMA statements.
- Staging holds a copy of production data. The script prints only counts and amounts, never names, emails or bank details.
- Staging mail goes only to `delivered@resend.dev` and `chpecson+…@gmail.com` aliases (`apps/portal/src/lib/mail-guard.ts`). Use test players whose addresses are on that list.
- Set `--since` to the staging release that carries R3. The default is the last 7 days. A row that finds nothing in the window is SKIP, because no rows prove nothing.

`read` checks:

| Id | Spec | Passes when |
|---|---|---|
| migrations | plan | Migrations 0111 to 0115 are applied. |
| guarantee-line | 4.6, 7.4 | `portal_settings.checkin_guarantee_line` exists and is off. |
| tolerance-field | 4.3 | `plan_payments` has a `written_off*` column. Then this check is SKIP until scenario tolerance runs. |
| card-price | 4.5, 9 | Every card link in the window costs the amount of a plan payment (full, first, second or next due). |
| link-floor | 4.4, 9 | Every login token, invitation and payment link minted in the window lives 72 hours or more. |
| welcome-pack | 6.3 | No `welcome_pack*` send (except resends), and no recipient got the pack twice. |
| split-requests | 4.7, 9 | Unpaid split or custom players made no opportunity request. If none is found, the check is SKIP. |
| decline-storage | 7.1, 7.2 | A guarantee status and a presentation log exist. |

### Scenarios (they write test data on staging)

Each scenario first checks its preconditions read-only and prints its steps. It writes nothing until you add `--yes`. Credentials come from files. Ask the operator for them with the secret prompt (`request_secret`, `delivery: "file"`, one field each for email and password), pass the file paths, and never print or log the contents.

| Scenario | Spec | Needs | Proves |
|---|---|---|---|
| `tolerance` | 4.3, 9 | `--submission-a`, `--submission-b`: €2,500.00 plans at proof_uploaded. Staff with funds reviewer rights. | €2,486.00: payment received email, written off 1400, no 28. €2,480.00: 28 to the player and the payer, and a team flag. |
| `card` | 4.5, 9 | `--submission`: a €2,500.00 plan awaiting payment. Staff. Its player. `--other-player-*`: another player awaiting payment. | The card link and its email are €2,500.00. The payment screen shows €2,500.00. No player sees a card option. |
| `split-outreach` | 4.7, 9 | `--submission`: a split plan with payment 1 in. Its player. | No request button, and the request API refuses with 4xx and writes no row. |
| `decline` | 7.2, 9 | A player with two "Matched for you" opportunities. Staff. `--staff-player-path` (the staff page of that player). | Tell us why makes a review item and the status stays the same. Decline anyway sets "Ended: declined matched opportunity" and both actions are logged. |
| `link-expiry` | 4.4, 9 | `--submission`: a plan whose place is held 2 days from today. Staff. | A resent login link is stored with 72 hours or more of life, and does not end before the held deadline. |

The credential flags are `--staff-email-file`, `--staff-password-file`, `--player-email-file`, `--player-password-file`, `--other-player-email-file` and `--other-player-password-file`. Get test players from `pnpm --filter @fxp/portal staging:seed` (seed-* accounts) or create them in the staging admin. Staff calls use the portal's own routes (`/api/approvals/<id>/plan`, `/api/approvals/<id>/login`). Player screens use Playwright (Flashwright, through `apps/portal`'s `@playwright/test`).

## 3. Report

Paste both tables as the scripts print them: Check, Spec, Result, Detail, then the verdict line. Under the tables, list each FAIL with its spec section and the R3 issue that owns it (#588 to #603). Name each SKIP and say what would turn it into a PASS or a FAIL. Never report a SKIP as a pass. R3 is signed off only when both the bundle and the staging verdicts are PASS.
