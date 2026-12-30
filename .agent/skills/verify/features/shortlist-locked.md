# Shortlist form locked until paid in full

The Shortlist form opens when the player is paid in full and has a video, or has said they have too few clips. Before the last payment is confirmed the card stays, locked: "The Shortlist form opens once your payment is complete.", then what is left to pay (#897).

## Sub-features

- `locked-screens` the locked card on both Homes, the video step, the old flow's Shortlist step and `/player/shortlist`. No screen has a link to the form or a field of it.
- `locked-pay` a Split's second payment has one "Pay now" on each screen. It records the choice to pay early, then opens the payment step at the second payment, also before the video is approved.
- `locked-checking` a proof, a deposit or unconfirmed first funds: "We are checking your payment", with no pay button.
- `locked-other` a plan of three payments and a balance from GHL show the amount and the date. An older player's ledger balance asks for the settle date.
- `locked-api` `GET /api/player/shortlist` answers `open: false` with the balance. Both saves answer 409 and store nothing.
- `locked-approve` approving the video opens the form for a paid player and the second payment for a Split player who owes it. Everyone else stays on the video step.
- `locked-sent` a form or a draft saved while owing is kept. It is there when the last payment opens the form, with no new submit. Staff read it and edit it all the time.

## How to get to it (user POV)

- Player: Home, the step Footage (`/player/home?step=video`), or `/player/shortlist`.
- Staff: Player Detail, the Shortlist card (`/players/<contact>?open=shortlist#shortlist`).

## Driving it with Playwright

Preconditions: a fresh `launch.mjs`, and the seed players `funds_received_split`, `proof_uploaded`, `overdue`, `second_proof_uploaded` and `funds_received`.

- **All sub-features.** Run `walks/shortlist-locked.mjs`. It sets its rows by SQL, confirms the payments with the plan page's own calls, and prints one PASS or FAIL line per check, with the acceptance criterion of #897.
- **By hand.** `getByText("The Shortlist form opens once your payment is complete.")` and `getByRole("button", { name: "Pay now" })`.
- **Second view.** `SELECT club_outreach_started_at FROM payment_plan_extras`: the day a new-flow plan was paid in full. A plan paid before #186 has none and still opens the form.

Status: proven locally on 2026-12-30 with its walk.

## Gotchas

- The payments of the seed players stay changed. Before the next walk run `cleanup.mjs`, then `launch.mjs`.
- A highlight link that is only in live GHL cannot be checked without the key: `tests/shortlist-locked-until-paid-897.test.ts` does.
- "Pay now" is a button, not a link: the payment step hides the second payment until the choice is recorded.
