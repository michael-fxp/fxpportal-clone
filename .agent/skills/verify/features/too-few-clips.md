# Too few clips

A player with too few clips presses "I don't have enough clips yet" on the video step, confirms, and goes on with the other steps. Once the player's first funds are confirmed, staff see "No clips yet" with the date and each admin gets one notice. The player and the parent get no message: the team contacts them by hand (#822).

## Sub-features

- `clips-button` the button and its confirm step, above the footage form. The guide lock does not lock it.
- `clips-marked` after the confirm: a note with the date in place of the button, the Shortlist form's card (open when the player is paid in full, else locked, #897), the footage form still there. The step is not done.
- `clips-guardian` a guardian can press it for a linked child. Every other account is refused by `POST /api/player/video/too-few-clips`.
- `clips-staff` the Video column of the Players list, the header of Player Detail, and one `too_few_clips` notice for each active admin. All of it only after the first funds (the rule of #819 for footage): before that the mark is stored and staff see nothing.
- `clips-balance` a marked player who still owes sees the Shortlist form locked with what is left to pay, on Home, the video step and the form's page (#897).
- `clips-clear` a first send of footage clears the mark (`cleared_at`). Anonymising the player deletes the account's marks and the notices of those marks.
- `clips-owner` a mark is its account's, whatever GHL contact the account has. Only the player's footage or an anonymise ends it. A highlight link in GHL hides it on the staff pages and completes the video step, but the mark stays. The next account of a contact starts with no mark. The walk does not cover this: `tests/too-few-clips-822.test.ts` and `tests/shortlist-form-702.test.ts` do.
- `clips-shortlisted` a submitted Shortlist form with no video, in the form, the portal or GHL, does not make a player shortlisted: the admin card says "no highlights video yet". The tests cover this, not the walk.

## How to get to it (user POV)

- Player: Home, the step Footage (`/player/home?step=video`).
- Staff: `Players`, the Video column; open the player for the header; the bell for the notice.

## Driving it with Playwright

Preconditions: `ffmpeg`, a fresh `launch.mjs`, and the seed players `proof_uploaded`, `funds_received` and `overdue`.

- **All sub-features.** Run `walks/too-few-clips.mjs`. It sets its rows by SQL, uploads real files, and prints one PASS or FAIL line per acceptance criterion of #822.
- **By hand.** `getByRole("button", { name: "I don't have enough clips yet" })`, then the confirm button in the dialog. The result is the note "On <date> you told us that you don't have enough clips yet."
- **Second view.** `SELECT * FROM player_few_clips WHERE cleared_at IS NULL`, and `notifications` with the kind `too_few_clips` (the link holds the mark's id: `/players/<contact>?clips=<id>`).

Status: proven locally on 2026-12-28 with its walk.

## Gotchas

- The walk anonymises the seed player `overdue`. Before the next walk run `cleanup.mjs`, then `launch.mjs`: a launch with the server already up does not seed again. The walk removes the audit row of the anonymise, because that row stops the seed.
- The walk starts only when its three seed players have no footage, mark, CV, form, guide or audit rows. If they have some, it stops, names the tables and changes nothing. It deletes only the rows on those players and its own guardian, and puts the two settings back.
- A new local database has no `player_seed` row, so the Players list says "Not seeded yet". The walk adds the row and removes it.
- A guardian request with no child, or with the wrong one, answers 409 (the child was switched), not 403.
