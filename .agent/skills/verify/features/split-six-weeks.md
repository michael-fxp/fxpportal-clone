# Second payment of a Split: due within 6 weeks

The second payment of a plain Split is due 42 days after the first payment, also when the highlight video is approved earlier or later. A stored date (a reviewer's date, an approved change, a date the payer picked) wins. A Custom plan keeps its own dates. When the first payment is recorded late, the payer still gets 7 days after Funds received. A letter from before #908 keeps its own rule (`payment_plan_extras.second_due_six_weeks` is empty) until Change plan writes a new letter (#908).

## Sub-features

- `split-words` "due within 6 weeks of your first payment" in the Acceptance Letter, its email, the payment screen and the registration page. Onboard Player has a note under the split price.
- `split-date` after the first payment, the payment screen and the registration page show the date.
- `split-reminders` the payer gets a reminder 7 days and 1 day before the date. The overdue email and the team flag come the day after it. An approved video starts no reminder.
- `split-tasks` a deposit converted by hand counts from the day Airwallex settled it. An open "Call the payer" task of an older plan joins the 28 days overdue flag.
- `split-terms` `/terms` has the sentence and a new version. A player who accepted an older version still sees that version on `/player/agreement`.

## How to get to it (user POV)

- Staff: `/onboarding` (Split), then the registration (`/approvals/<id>`).
- Player: Home, then "Secure my spot" (`/player/home?step=onboarding`).

## Driving it with Playwright

Preconditions: a fresh `launch.mjs` with `FX_FAKE_RATES=on`, and `pdftotext` and `pdftoppm` on the path.

- **All sub-features.** Run `walks/split-six-weeks.mjs`. It prints one PASS or FAIL line per check, with the acceptance criterion of #908.

Status: proven locally on 2026-12-31 with its walk.

## Gotchas

- Seeds and SQL need `second_due_six_weeks = 1` for the 6-week rule, and `funds_received_at` near `first_funds_on`: a late record moves the date.
- Mail to `@example.test` is refused, and the letter PDF is stored only when its email goes out. `scripts/render-letter.mts` makes both from the saved snapshot, with a made-up bank account.
- The dates of the seed players stay changed. Before the next walk run `cleanup.mjs`, then `launch.mjs`.
