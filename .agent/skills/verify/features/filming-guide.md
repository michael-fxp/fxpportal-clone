# Filming guide and the video step

A new player's video step opens on the written instructions, then the guide video and its tick, then Photos. While staff have set a guide link and the player has not watched and ticked, the whole form is locked. The server refuses a first send without the watched record (#228, #821).

## Sub-features

- `guide-text` the region "Before you start": what to include, photo quality, how to film and how to add clips. It has no Hide button before the first read. The first read is the tick, or with no guide link the move from Photos to Clips.
- `guide-lock` with a link: every field is off, the form stays on Photos and its only button is "Watch the guide first", which moves focus to the guide.
- `guide-tick` the tick opens when the video has played to its end. A jump ahead is pulled back. The tick posts `/api/player/video/filming-guide` and opens the form without a reload.
- `guide-server` `POST /api/player/video` answers 409 for a first send with no row in `player_filming_guide`.
- `guide-never` never locked: no link, a player who watched before, a resend of missing files, a revision request.
- `guide-setting` staff set the link in Settings, Payment, "Filming guide video".

## How to get to it (user POV)

- Player: Home, the step Footage (`/player/home?step=video`). It opens after the payment proof and the invoice details.
- Live player: Me, "Send footage". The same form in a dialog.
- Staff: `Settings`, the payment card.

## Driving it with Playwright

Preconditions: `ffmpeg`, and the seed players `funds_received`, `funds_received_split` and `overdue`. The first Home of a paid player shows "You're in" once, whatever step the address asks for: open `/player/home` first.

- **All sub-features.** Run `walks/filming-guide.mjs`. It makes its own guide video, uploads real files, sends the form, and prints one PASS or FAIL line per expectation of #821.
- **By hand.** `page.locator("video.ds-guide__video")`, `getByRole("checkbox", { name: /I've watched this/ })`, and the region "Before you start". The result is "Form unlocked. Add your photos below."
- **Second view.** `SELECT * FROM player_filming_guide`, and `player_videos` for the send.

Status: proven locally on 2026-12-28 with its walk, except the "Send footage" dialog on Me.

## Gotchas

- Playwright's Chromium has no H.264: use a WebM guide.
- `POST /api/player/video/cv-photo` answers 404 for a seed player: they have no CV photo.
- The page never goes quiet on the network while it holds the guide video, so cap that wait.
