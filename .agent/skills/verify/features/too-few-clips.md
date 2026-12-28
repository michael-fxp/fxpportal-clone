# Too few clips

A player with too few clips presses "I don't have enough clips yet" on the video step, confirms, and goes on with the other steps. Staff see "No clips yet" with the date and each admin gets one notice. The player and the parent get no message: the team contacts them by hand (#822).

## Sub-features

- `clips-button` the button and its confirm step, above the footage form. The guide lock does not lock it.
- `clips-marked` after the confirm: a note with the date in place of the button, the Shortlist form open, the footage form still there. The step is not done.
- `clips-guardian` a guardian can press it for a linked child. Every other account is refused by `POST /api/player/video/too-few-clips`.
- `clips-staff` the Video column of the Players list, the header of Player Detail, and one `too_few_clips` notice for each active admin.
- `clips-clear` a first send of footage removes the mark. Anonymising the player removes the mark and its notices.

## How to get to it (user POV)

- Player: Home, the step Footage (`/player/home?step=video`).
- Staff: `Players`, the Video column; open the player for the header; the bell for the notice.

## Driving it with Playwright

Preconditions: `ffmpeg`, a fresh `launch.mjs`, and the seed players `proof_uploaded`, `funds_received` and `overdue`.

- **All sub-features.** Run `walks/too-few-clips.mjs`. It sets its rows by SQL, uploads real files, and prints one PASS or FAIL line per acceptance criterion of #822.
- **By hand.** `getByRole("button", { name: "I don't have enough clips yet" })`, then the confirm button in the dialog. The result is the note "On <date> you told us that you don't have enough clips yet."
- **Second view.** `SELECT * FROM player_few_clips`, and `notifications` with the kind `too_few_clips`.

Status: proven locally on 2026-12-28 with its walk.

## Gotchas

- The walk anonymises the seed player `overdue`. Before the next walk run `cleanup.mjs`, then `launch.mjs`: a launch with the server already up does not seed again. The walk removes the audit row of the anonymise, because that row stops the seed.
- A new local database has no `player_seed` row, so the Players list says "Not seeded yet". The walk adds the row and removes it.
- A guardian request with no child, or with the wrong one, answers 409 (the child was switched), not 403.
