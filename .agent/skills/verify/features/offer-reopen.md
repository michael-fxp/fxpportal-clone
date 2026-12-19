# Offer reopen

When an offer's deadline passes unpaid, the player sees "Your spot has been released" and can ask once to reopen it. The payment-flow job reopens the offer at the same price, with a new deadline at 23:59 the next day in the player's time zone. That time zone is the one staff confirmed on the letter setup ("Player's time zone", `offer_zone`), not a guess from the player's country (#621).

## Sub-features

- `reopen-released` the released screen: "Your onboarding date passed", "Your offer expired on DD/MM/YYYY", the "If reopened" panel ("Same price, 24 hours"), and the buttons "Request to reopen" and "Speak to the team".
- `reopen-request` "Request to reopen" posts `/api/player/payment/reopen`. The screen then shows the pending message.
- `reopen-cron` 25 minutes or more after the request, the payment-flow cron reopens the offer: the deadline is 23:59 the next day in `offer_zone`, the player gets a notice "Your offer is open again", and email 26 is attempted.
- `reopen-staff-view` `/approvals/[id]` shows "Reopen requested at …. Reopened at … (player request)" and the new "Offer expiry".
- `reopen-zone` staff set "Player's time zone" on the letter setup before the offer. The reopen deadline follows it (#621).

## How to get to it (user POV)

- Player: sign in while the offer is expired. Every page shows the gate screen. `/player/payment` shows the released screen directly.
- Staff: `Approvals`, then the registration. The letter setup section has "Player's time zone".

## Driving it with Playwright

Preconditions:

- Local seed `expired`: EUR offer €2,500.00 (One Window · Winter 2027), expired yesterday. Player `player:expired`, registration `/approvals/seed-sub-expired`.
- The cron secret from `cron.secret` (SKILL.md Launch).

- **Released screen (reopen-released).** `open({ as: "player:expired", width: 390 })`, `goto("/player/payment")`. The region "Your spot has been released" is visible, with the button `Request to reopen`.
- **Zone (reopen-zone).** As admin at 1280, on `/approvals/seed-sub-expired`, press the next action `Set a new expiry date` (or the closed row `Set a new offer expiry`), which opens the form, then set `getByLabel("Player's time zone")` to a zone whose date differs from the country's zone at the time of the run. For example, a country in Europe and the zone `Pacific/Auckland`. Save. Reload, and the field keeps the value. If the letter setup is not editable in the expired state, seed `payment_plans.offer_zone` by SQL and say so in the report.
- **Request (reopen-request).** As the player, click `Request to reopen`. The POST answers 2xx and the pending text shows.
- **Run the job (reopen-cron).** Backdate the request instead of waiting 25 minutes (seeding; say so in the report): `UPDATE payment_plans SET reopen_requested_at = datetime('now','-30 minutes') WHERE submission_id = 'seed-sub-expired'` (local). Then `curl -X POST -H "x-fxp-cron: $(cat <state>/cron.secret)" http://localhost:<port>/api/payment-flow/cron` answers 200.
- **Result.** The player's `/player/payment` shows the open offer with the new deadline. The staff page shows "Offer expiry" in the summary with tomorrow's date in the chosen zone, and "Reopened at" in the closed row `Plan terms` (press the row to open it). The second view is `SELECT offer_zone, offer_expires_on, offer_deadline_at, reopen_requested_at, reopened_at FROM payment_plans WHERE submission_id = 'seed-sub-expired'`.
- **Proof.** Captures of the released screen, the pending state, the reopened screen and the staff row, plus the SELECT.

Status: view proven (2026-12-17: `/player/payment` as `player:expired` at 390 shows the released screen and `Request to reopen`). Every later step is unproven.

## Gotchas

- The job reopens only after `REOPEN_DELAY_MS` (25 minutes). Backdating `reopen_requested_at` is seeding. Say so in the report.
- A non-EUR offer needs fresh Airwallex rates. In no-key mode the rates fail and the job answers "rates" without reopening. Use the EUR seed.
- A reopen is allowed once. The next launch's `payments:seed` writes the `expired` state again.
- The bug shows only when `offer_zone` and the country's zone give different dates at 23:59 the next day. Choose zones that make the two dates differ, or the check cannot fail.
- Email 26 goes to `@example.test` and the guard refuses it (`payment_mail_refused` in `server.log`).
