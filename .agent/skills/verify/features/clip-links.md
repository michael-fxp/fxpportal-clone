# Clip links

A clip is an uploaded file or a YouTube link. The player says what each link is. A single clip has no title and no timestamps, and counts its full length. A full video needs timestamps and a title, and counts its time ranges. Files keep their own rule: 1 minute or longer needs timestamps (#823).

The browser reads each link's length from YouTube's embed player, in a hidden frame without YouTube's widget script, in Video Highlights and in "Send new footage" only (#877). The server trusts that length, and refuses a link with none. There is no API key and no server lookup.

## Sub-features

- `kind-choice` the group "What is this link?" with Single clip and Full video. The form and the server refuse a link with no kind.
- `kind-fields` Single clip shows no other field. Full video shows Title and Timestamps, both required. The server drops a title or timestamps sent with a single clip.
- `length-read` "Reading this video's length…", then "Length 1:20". The total counts a link only after that, and Send waits with "Checking lengths…".
- `length-problem` one message each for a video that is not there, a closed embed, a live stream and no answer. Each has Try again, counts nothing and keeps the player on Clips.
- `length-range` a full video's times past the end of the video are refused, with the video's length.
- `length-private` YouTube gets the video's ID and the portal's origin. It never gets the page's path or query, and nothing is played.
- `length-lazy` no request to YouTube before a YouTube link is in a clip row. Extra clips and revision requests never ask YouTube.
- `length-many` 80 links are read 4 at a time while the form stays usable.
- `kind-repeat` one YouTube video counts once, by its id, on the form and on the server. The repeated link says "This video is already in your clips, so this link adds no time." A full video always counts its timestamps. "Request a revision" and extra clips have no 2:00 minimum, so they do not say it.
- `kind-staff` the kind is under each link on the admin's and the editor's card, in the ZIP's `links.txt`, and on the player's extra clips in Market.
- `kind-old` a link sent before has no kind and still shows. When the player sends footage again, the form asks for its kind.

## How to get to it (user POV)

- Player: Home, the step Footage, part Clips, "or paste a link". The same rows are in "Request a revision" and in "Upload extra clips" from a club feedback card (`/player/home?step=video&extra=<feedback id>`).
- Admin: Videos, a card. Player Detail, Market, for extra clips.
- Editor: Editor's Task Board, a card.

## Driving it with Playwright

Preconditions: `ffmpeg`, and the seed players `funds_received` and `funds_received_split`.

- **The `kind-` sub-features except `links.txt`.** Run `walks/clip-kind.mjs`. It takes about 90 seconds on a warm server and prints one PASS or FAIL line per expectation.
- **The `length-` sub-features.** Run `walks/youtube-length.mjs`, also about 90 seconds. Both walks replace YouTube's frame with `scripts/youtube-stub.mjs`, so they do not depend on YouTube.
- **The real YouTube.** Run `walks/youtube-length.mjs --real`. It opens public videos and sends nothing. Set `LIVE_ID` to a stream that is live now, and `REAL_IDS` to 80 video IDs for the long form.
- Do not run two of these walks at the same time: they use the same seed players.
- **By hand.** `getByRole("group", { name: /^Clip 1/ })`, then `getByRole("radio", { name: "Single clip" })`. The result is no other field.
- **Second view.** `SELECT url, title, timestamps, link_kind FROM player_video_files WHERE kind = 'clip'`, and `player_extra_clips`.

Status: proven locally on 2026-12-30 with both walks, and with `--real`. `links.txt` is proven by `video-media-zip.test.ts` only.

## Gotchas

- A row's name is "Clip 2 Optional" from the second clip on.
- With more than 10 clips, a finished row folds to one line with an Edit button.
- The made-up links have no YouTube still, so `i.ytimg.com` answers 404.
- A made-up video ID needs 11 characters. With any other length the form says the video is not there and does not ask YouTube.
- A POST to `/api/player/video` needs `durationSeconds` on each YouTube clip.
- YouTube gives error 150 for a private, a deleted and a closed-embed video alike, so the form shows one message that names the three.
- YouTube marks a stream as live only once it plays, and the form never plays it. A loaded video that stays at 0 seconds gets the live stream message after about 4 seconds.
- A length counts only when two answers more than 1 second apart agree, so each link takes about 2 seconds. A length that grows between them is a live stream.
- With `referrerpolicy="no-referrer"` YouTube refuses every video with error 153. The frame needs `origin`.
