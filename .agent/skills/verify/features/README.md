# Portal verification map

This folder is the maintained source for verifying what portal users see. Read this index before you drive the app, then use the matching feature file as the recipe. Launch, doctor, evidence and cleanup are in `../SKILL.md`. The older map in `.agent/skills/fxp-qa/features/` covers users, onboarding, approvals and player home. Use it for those features.

## Baseline preconditions

- Local: `launch.mjs` printed `READY http://localhost:<port>` and `doctor.mjs` exits 0. The local D1 has the verify admin and every payment-flow seed player, all with one password.
- Staging: `doctor.mjs --target staging --email-file F --password-file F` exits 0. Staff credentials are in files. Player accounts on staging are test data that you make with a prefix (`../SKILL.md` Staging).
- Never drive a server that this run's `launch.mjs` did not start, and never drive production.

## Roles and accounts (local)

| Who | `open()` / `shot.mjs` | Lands on | Width |
|---|---|---|---|
| Admin, funds reviewer | `--as admin` (`verify-admin@example.test`) | `/` | 1280 |
| Player in payment state `<state>` | `--as player:<state>` (`pay-<state>@example.test`) | `/player/home`, or the gate screen | 390 |

The seed states are `terms`, `awaiting_payment`, `awaiting_payment_split`, `expired`, `proof_uploaded`, `card_requested`, `card_link_sent`, `funds_received`, `funds_received_split`, `second_proof_uploaded` and `overdue`. Staff open each one at `/approvals/seed-sub-<state-with-hyphens>`. No seed player is live (its Window ready score is 40 of 100), so `/player/opportunities` redirects them to `/player/home`. There is no seeded opportunity, message, CV, guardian, closer or partner.

## Driving conventions

- Players at 390 px, staff at 1280 px, dark theme, 2x captures (`capture()`).
- Use role locators and accessible names from the ARIA snapshots. The handles in these files come from source and from captured snapshots.
- Call `settle(page)` before each capture or assertion that follows a navigation. Route changes show the "Loading the page" Skeleton first.
- Seed a precondition by SQL only when no user path creates it. Use `wrangler d1 execute portal-db-local --local` from `apps/portal`, and name the seeding in the report.
- Restore after a mutation: the next `launch.mjs` writes the seed states again. Remove rows you added outside the seed by hand.

## Proof and skip reporting

- Capture the user action and the resulting state, plus a second read-only view (reload or SELECT) for a mutation.
- Record the feature ID, the sub-feature ID, the entry point and the account with every artifact (`<name>.log.json` holds the account and the width).
- When a path cannot be reached, report the command you tried and the precondition that is missing. Do not report a skipped entry point as verified through another path.
- Status words in each file: **proven** (driven end to end on the date given), **view proven** (the page was captured, no interaction), **unproven** (handles from source only; confirm them, then update the status).

## Feature entry contract

Each file has an H1 and one paragraph, then four H2s in this order: `Sub-features`, `How to get to it (user POV)`, `Driving it with Playwright` (it starts with `Preconditions:`, then labelled bullets with the action, the call and the observable result) and `Gotchas`.

## Features

- [Sign in](./sign-in.md): the login form, API sign-in, wrong password, the signed-out redirect.
- [Auth shell](./auth.md): every signed-out screen (sign in, forgot and reset password, invitation, change password, activation, the expired link) in every state at 390 and 1280 px, and the screenshot spec.
- [Payment recording](./payment-recording.md): staff record first and second payments; a short second payment and its top-up (#633). Proven.
- [Player opportunities](./player-opportunities.md): Matched for you, the Requested tab, Answer now, the decline step at 390 px (#628).
- [Player requests](./player-requests.md): the Player requests tab, its preview, Not a fit with an internal note, the refusals, the bells and the counts (#862). Proven.
- [Staff Messages inbox](./staff-inbox.md): inbox rows with the Player or Guardian badge and the Payment pending tag (#618).
- [Offer reopen](./offer-reopen.md): an ended offer, Request to reopen, and the new deadline in the player's time zone (#621).
- [CV upload and history](./cv-upload.md): Upload my CV (prefill), Start blank, and the staff CV history (#619).
- [Filming guide and the video step](./filming-guide.md): the instructions and the guide video above Photos, the lock until the tick, and who is never locked (#821). Proven.
- [Clip links](./clip-links.md): single clip or full video for each link, in the footage form, a revision request and extra clips, and what staff see (#823); the length of each YouTube video, read in the browser (#877). Proven.
- [Too few clips](./too-few-clips.md): "I don't have enough clips yet" on the video step, the mark staff see, and what removes it (#822). Proven.
- [Shortlist form after the video](./shortlist-after-video.md): the button on the video step after a send or with a GHL highlight link, the submitted card, and who does not get it (#875, #857). Proven.
- [Shortlist form locked until paid](./shortlist-locked.md): the locked card and what is left to pay on every screen, Pay now, where the approval leads, and the form after the last payment (#897). Proven.
- [Second payment of a Split](./split-six-weeks.md): the 6-week rule in the letter, its email and every screen, the date after the first payment, the reminders, and the Terms version (#908). Proven.
