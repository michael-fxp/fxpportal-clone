# Shortlist form after the video

Once a player has a video, the video step shows the Shortlist form's card with one full-size button, "Open Shortlist form". A video is footage the player sent, or a highlight link from GHL. After the submit the card says "Submitted" and has a secondary button, "View Shortlist form" (#875, #857).

## Sub-features

- `after-send` the button comes with the answer to the send, with no reload. The step scrolls into view and takes the focus.
- `after-ghl-link` a new-flow player whose only video is a GHL link gets the button and the form. The link is filled in, and is required.
- `after-older` an older player with a GHL link gets both only when paid in full. With a balance there is no button, and `/player/shortlist` is the settle-date screen.
- `after-none` a new-flow player with no video and no too-few-clips mark has no button, and `/player/shortlist` says "Send your footage first".
- `after-off` with `shortlist_v1` off there is no button.

## How to get to it (user POV)

- Player: Home, the step Footage (`/player/home?step=video`). An older player's step is Video highlights.

## Driving it with Playwright

Preconditions: `ffmpeg`, a fresh `launch.mjs`, and the seed players `proof_uploaded`, `funds_received_split`, `funds_received` and `overdue`.

- **All sub-features.** Run `walks/shortlist-after-video.mjs`. It sets its rows by SQL, sends real files, fills in the form, and prints one PASS or FAIL line per check, with the acceptance criterion of #875.
- **By hand.** `getByRole("link", { name: "Open Shortlist form" })`.
- **Second view.** `SELECT submitted_at, answers_json FROM shortlist_forms`.

Status: proven locally on 2026-12-29 with its walk.

## Gotchas

- A seed player's contact is portal-only (`skipped-`), so it cannot hold a GHL link. The walk gives `funds_received_split` a made-up contact ID and puts the old one back.
- A submitted player who owes money sees "Submitted. You'll be shortlisted once your balance is paid." in place of the badge.
- The form's check reads the D1 copy of the GHL contact. With no copy it finds no link.
