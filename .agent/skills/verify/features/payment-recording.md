# Payment recording

A funds reviewer records the money a player sent on the registration page `/approvals/[id]`. When a payment arrives short of what is due, the page shows a "Short transfer" alert and keeps the form open. The reviewer then records the rest, and the instalment is paid in full.

## Sub-features

- `pay-first` record the first payment (form "Record payment": method, "Amount received", currency, date).
- `pay-second` record the second payment of a split plan (form "Record second payment").
- `pay-second-topup` a short second payment, then the rest: "Short transfer" shows, then the form and the alert are gone (#633).
- `pay-overdue` the payment-flow job flags an unpaid second payment ("Second payment overdue"), and recording it in full clears the flag.
- `pay-accept` when the amount is within tolerance (€12.50 on €1,250.00), the button reads "Accept as paid in full". After a short payment, the page's "Payment tasks" card "Short payment" (also on `/payment-tasks`) has the approver override: "Reason (needed to override)" and the button `Override` (#633 item 3).

## How to get to it (user POV)

- Sidebar `Approvals`, then the player's registration. Or open `/approvals/<submission id>` directly.
- Sidebar `Payment tasks` (`/payment-tasks`) lists short-payment and convert tasks, with "Record payment" and "Record EUR amount".

## Driving it with Playwright

Preconditions:

- Local, launched with seeding. `--as admin` is a funds reviewer (`payments:seed --reviewer`).
- Seed plans: `/approvals/seed-sub-funds-received-split` and `/approvals/seed-sub-overdue`. Both are split plans: the first payment of €1,250.00 is received and the second of €1,250.00 is open. On `overdue` the due date has passed.

- **Open.** `open({ as: "admin", width: 1280 })`, then `goto("/approvals/seed-sub-funds-received-split")`. The heading `Second payment` and the form `getByRole("form", { name: "Record second payment" })` are visible, with "Locked quote for what is due now: €1,250.00".
- **Short payment.** In the form, fill `getByRole("textbox", { name: "Amount received" })` with `1000`. Click `getByRole("button", { name: "Date received" })`, then in `getByRole("dialog")` click the day button (named like "Thursday, December 17th, 2026", in the host time zone). Click `Record second payment`. The POST answers 200. After a reload, `getByText("Short transfer")` is visible.
- **Rest (pay-second-topup).** Do the same with `250`. The POST answers 200 and `getByText("could not be saved")` is absent. After a reload the form is gone and "Short transfer" is gone.
- **Overdue first (pay-overdue).** Run `walks/payment-recording.mjs --state overdue --cron`. The cron answers 200, then "Second payment overdue" is visible before the short payment.
- **Second view.** `SELECT seq, method, amount_minor, received_on FROM plan_payments WHERE submission_id = '<id>'` shows the seq 2 rows (100000 and 25000).
- **Proof.** All of the above is in one command: `mise exec node@22.13.0 -- node .agent/skills/verify/walks/payment-recording.mjs [--state funds_received_split|overdue] [--cron] [--short 1000] [--rest 250]`. It writes 4 captures, `plan-payments.json`, `server-mail.txt` and `result.json` to the evidence folder and prints PASS or FAIL for each expectation.

Status: `pay-second` and `pay-second-topup` are proven on `funds_received_split`. `pay-overdue` (with the top-up) is proven on `overdue --cron` (2026-12-17, 810992bb). On that build both runs PASS locally, so #633 did not reproduce on local D1. `pay-first` and `pay-accept` are unproven.

## Gotchas

- #633 was seen on staging (remote D1) and not locally. To verify the fix, also run the same steps on staging with a prefixed test plan (SKILL.md Staging; `fxp-guardian-messaging-verify/fixtures.mts` builds plans from the same seed shapes). Until then, a local PASS proves only the local path.
- The walk changes the seed plan. Run it again only after `launch.mjs` (or `payments:seed --state <state> --reviewer verify-admin@example.test --password "$(cat .../admin.password)"`, with the output hidden, because it prints the password).
- The mails to the player and the payer (email 28 for a short payment, email 30 for paid in full) go to `@example.test`. The guard refuses them, so `server-mail.txt` shows `{"event":"payment_mail_refused"}`, not a subject. That proves an email was attempted, not which email.
- Without `--as admin` as funds reviewer, the form is not there (`reviewer && !review.second.recorded`).
- The page logs a React hydration-mismatch console error on every load. It was present before this work and is not a failure of the feature.
