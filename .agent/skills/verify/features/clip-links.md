# Clip links

A clip is an uploaded file or a YouTube link. The player says what each link is. A single clip has no title and no timestamps, and counts 10 seconds. A full video needs timestamps and a title, and counts its time ranges. Files keep their own rule: 1 minute or longer needs timestamps (#823).

## Sub-features

- `kind-choice` the group "What is this link?" with Single clip and Full video. The form and the server refuse a link with no kind.
- `kind-fields` Single clip shows no other field. Full video shows Title and Timestamps, both required. The server drops a title or timestamps sent with a single clip.
- `kind-total` the total is called an estimate while a single-clip link is in it. Twelve make 2:00.
- `kind-repeat` one YouTube video counts once, by its id, on the form and on the server. The repeated link says "This video is already in your clips, so this link adds no time." A full video always counts its timestamps. "Request a revision" and extra clips have no 2:00 minimum, so they do not say it.
- `kind-staff` the kind is under each link on the admin's and the editor's card, in the ZIP's `links.txt`, and on the player's extra clips in Market.
- `kind-old` a link sent before has no kind and still shows. When the player sends footage again, the form asks for its kind.

## How to get to it (user POV)

- Player: Home, the step Footage, part Clips, "or paste a link". The same rows are in "Request a revision" and in "Upload extra clips" from a club feedback card (`/player/home?step=video&extra=<feedback id>`).
- Admin: Videos, a card. Player Detail, Market, for extra clips.
- Editor: Editor's Task Board, a card.

## Driving it with Playwright

Preconditions: `ffmpeg`, and the seed players `funds_received` and `funds_received_split`.

- **All sub-features except `links.txt`.** Run `walks/clip-kind.mjs`. It takes about 1 minute on a warm server and prints one PASS or FAIL line per expectation.
- **By hand.** `getByRole("group", { name: /^Clip 1/ })`, then `getByRole("radio", { name: "Single clip" })`. The result is no other field.
- **Second view.** `SELECT url, title, timestamps, link_kind FROM player_video_files WHERE kind = 'clip'`, and `player_extra_clips`.

Status: proven locally on 2026-12-28 with its walk. `links.txt` is proven by `video-media-zip.test.ts` only.

## Gotchas

- A row's name is "Clip 2 Optional" from the second clip on.
- With more than 10 clips, a finished row folds to one line with an Edit button.
- The made-up links have no YouTube still, so `i.ytimg.com` answers 404.
