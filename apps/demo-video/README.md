# Demo video: player onboarding, closer setup to Video Highlights

A narrated walkthrough of the whole player onboarding flow as it is on main, in 12 steps:

1. Closer setup: the closer searches the lead (the form fills from it), then sets the Price Book price (Two Window, €2,500.00, Pay in full), the currency, the Onboard by preset, the VAT question, the payer, the Pathway (verbal commitment, windows 1 and 2 with their level and line) and the Acceptance Letter fields (current level, goal move, what it's for, target regions, struggles, editable Letter opening preview, route, target country, case study), and saves.
2. Letter email: one email with the Acceptance Letter and the Open your portal button.
3. Letter PDF: the personal Acceptance Letter on the letterhead, printing the goal sentence and "where we start" paragraph under Your goal and money amounts in Courier.
4. Set password: the page welcomes the player by first name.
5. Home: the unpaid Home (black and gold) with the collapsible contacts bar above page content, Spot held countdown, welcome video (A message from Jay), What is waiting for you, regional transfer window and CV draft, then Secure my spot.
6. Payment: the wizard (plan, bank details with copy buttons, proof, review). Sending needs the "I sent … and agree to the Terms of Service" tick; there is no Terms step.
7. Proof sent: the compulsory invoice details screen ("Your invoice details" while Zoho invoicing is off, "Generate your Confirmed Payment Invoice" when it is on), then "Payment sent, we're verifying".
8. Funds received: the admin checks the proof, records the payment and ticks Funds received.
9. You're in: the email, then the You're in screen and unfolding the collapsible contacts card.
10. CV: the player confirms their details, then fills in the FXP CV form (not Upload a CV PDF), with an About me of 200 characters or more; the CV is generated on the FXP template and the admin opens it and approves it on CV Review.
11. Video highlights: two photos (the CV photo is photo 1), the "How to film your clips" guide, a two-minute clip with a title and timestamps, the clip note and the on-screen label (built from the CV); the card shows In review.
12. What's next: on the admin's journey, Shortlist and Opportunities are the next locked steps.

It is made with HyperFrames only. `assets/` (raw footage, voiceover) and `out/` (the render) are not in git.

## Acceptance criteria

Every new recording must meet all of these. Check each one on the snapshots (`npx hyperframes snapshot`) and on the rendered file before it replaces the current video.

- [ ] Every step above is on screen, in order, under its stepper label: Closer setup, Letter email, Letter PDF, Set password, Home, Payment, Proof sent, Funds received, You're in, CV, Video highlights, What's next.
- [ ] Closer form includes the updated Letter fields (`Current level`, `The move`, `What it's for`, ticked `Target regions`, `Struggles`, and the editable `Letter opening` preview), moving briskly with short holds while voiceover still fits.
- [ ] The Letter PDF prints the goal sentence and "where we start" paragraph under `Your goal`, plus money amounts in a monospace font (Courier) held long enough to read.
- [ ] Unpaid Home shows the collapsible `Your contacts` bar above page content, the Spot held countdown, What is waiting for you and the regional transfer window.
- [ ] Full payment only: the player is registered with Pay in full at €2,500.00. No caption or voiceover line mentions a split payment. (The Price Book option names both prices, and the Pay in full letter shows the portal's own boxes; that is the portal, not demo text.)
- [ ] The only email addresses on screen are `@example.test` test addresses, and local-only mail guard notices are hidden.
- [ ] Every scroll is smooth (eased); there are no jumps between scroll positions.
- [ ] The info card sizes to its content (one line, max 1200px wide) and is centred directly above the stepper; it covers neither device frame nor the captions.
- [ ] Each step lasts at least its voiceover line; no sentence is cut, and each sentence plays over the action it describes.
- [ ] The render is 1920×1080 at 30 fps, with AAC sound at about −16 LUFS (`ffmpeg -i out/onboarding-full.mp4 -af ebur128 -f null -`).
- [ ] `npx hyperframes check` reports 0 errors.

## Phase A: capture (local)

Everything runs on this machine against the local database. Nothing reaches GHL, Resend or a remote database.

1. Player: `SEED=<n> node capture/player.mjs` prints the made-up player of that seed (Faker: name, `<first>.<last>.<n>@example.test`, +1 202 555 01xx) and the GHL stub arguments for it.
2. Local database (`apps/portal`): back it up (copy `.wrangler/state`), then `pnpm db:migrate:local`. It needs an admin who is a funds reviewer, a closer on the Main price list, the `payment_flow_v2` setting on and placeholder bank details (`bootstrap:admin`, then `seedSettingsSql` and `seedLetterSql` in `src/server/payment-flow-seed.ts`). Restore the backup afterwards.
3. GHL stub: `pnpm --filter @fxp/portal video:stub --contact <id> --email <email> --name "<name>"` with the arguments from step 1 (port 4976). It serves the lead the closer picks.
4. Search engine (the lead search): `npx wrangler d1 migrations apply portal-search-engine-db --local`, then `npx wrangler dev --port 8788 --var SEARCH_ENGINE_TOKEN:<local token>` in `apps/portal-search-engine`. The capture adds the player to its local copy.
5. Portal: `CI=1 PORT=3171 GHL_READ_ONLY=1 GHL_API_BASE=http://127.0.0.1:4976 pnpm dev` in `apps/portal`, with `FX_FAKE_RATES=on` and the same `SEARCH_ENGINE_TOKEN`. When the worktree cannot open the encrypted settings, give the run throwaway process values instead and start it with `pnpm exec next dev -p 3171` (never read or edit the env files or `.env.keys`, and do not use `pnpm dev`, which decrypts them): `APP_URL`, `BUSINESS_TIME_ZONE`, a random `BETTER_AUTH_SECRET`, `SYNC_CRON_SECRET` and `CV_PHOTO_SIGNING_KEY`, stub GHL values, `ZOHO_BOOKS_ENABLED=false`, `BETTER_AUTH_SENTINEL=off` and `MAIL_CAPTURE=on` (the local capture mailer: no mail is sent). Settings left out (Resend, Airwallex, CV form and CV Generator addresses, support contact) count as unset. If Next asks to upgrade, run it again; do not upgrade.
6. Acceptance Letter PDF: `npx wrangler dev --port 8787` in `apps/welcome-pdf`.
7. Mail frames: `python3 -m http.server 8765 --bind 127.0.0.1 --directory /tmp/demo/mail` (default `MAIL_DIR`).
8. Mail builder: a temporary `apps/portal/scripts/.demo-mails.tmp.ts`. It builds `letterMail` (with the set-password link in full) and `youreInMail` with the portal's own code from the local plan row, and it gets the letter PDF from `POST /letter` with `valuesFor` of the letter snapshot. It writes `letter.pdf` and `mails.json` (`{ letter, youre }`, each `{ to, subject, html }`) to `MAIL_DIR`. Create it for the run, delete it after, and never commit it.
9. Run `SEED=<n> node capture/capture.mjs`. It launches the Chromium build at `CHROME_PATH` when set (for example Helium, headless over a pipe), else Playwright Chromium (falling back to system Chrome with `channel: "chrome"`), uses a desktop context (`1480×832 @1x`) for closer/admin/email and an iPhone 11 context (`414×896 @2x` = `828×1792`) for the player, encodes each contiguous device segment to `assets/seg-<n>.mp4` while immediately deleting raw JPEG frames, and writes `capture/marks.json`.
   - Inputs: `PASSWORD_FILE` (the local staff password, never printed), `CLOSER_EMAIL`, `ADMIN_EMAIL`, `PORTAL_URL` (default `http://localhost:3171`), `SEED`, `SAMPLES_DIR` (default `/tmp/demo/samples`) and `ENGINE_DIR` (default `../portal-search-engine`).
   - Only use `@example.test` accounts in the local database. Staff sign in through the auth API off camera.
   - Scrolls are eased in the page (`window.__smooth`): `reveal` scrolls an element's own box, then the page, only when the element is outside the readable band; nothing uses an instant scroll.
   - `tempo` shortens holds on the closer form, the rules and the CV form; their markers carry `brisk: true` for the build.
   - Local-only notices ("Not sent (test environment)" from the mail guard, the unset CV Generator address) are hidden in the page; they never show outside a local run.
   - The letter's first page is drawn with `pdftoppm` (Homebrew `poppler`) at 160 dpi, so the Courier amounts stay sharp; without it the run falls back to `sips` (72 dpi).
   - `capture/samples.mjs` makes two photos (the CV photo and the footage) and a two-minute clip (the footage must add up to 2:00) in `SAMPLES_DIR` at run time (macOS `qlmanage` and `sips`, and FFmpeg). They are test data and are never committed.

Afterwards, stop the servers, restore the local database, and delete the temporary mail files, samples and mail builder.

## Phase B: compose, narrate, render

```sh
node scripts/voiceover.mjs   # assets/vo/step-<n>.wav from script.md, one sentence at a time (Kokoro af_heart, -16 LUFS)
node scripts/build.mjs       # index.html from capture/marks.json + assets/vo/lines.json
npx hyperframes check
npx hyperframes snapshot --at <times>
HF_SEGMENTED_CAPTURE=true npx hyperframes render -o out/onboarding-full.mp4 --fps 30 --quality looks --video-frame-format png
```

`index.html` is generated. Edit `scripts/build.mjs`, `script.md`, or the reusable device-frame sub-compositions in `compositions/` (`macos-browser-frame.html`, `iphone11-frame.html`) and build again.

- **Disk:** a plain render keeps every captured frame until the end (about 1 MB a frame, roughly 10 GB for 5 minutes) on top of the extracted source frames (about 3.5 GB in `<tmpdir>/hyperframes-extract-cache-<uid>`). `HF_SEGMENTED_CAPTURE=true` encodes in segments and needs far less. Do not use `--start`/`--end` for this video: a range render goes through a plan with a 2 GB cap and fails. Delete the extract cache when you are done.
- **Voice timing:** in `script.md`, ` // ` splits a step's line into parts. `[[Marker label]]` at the start of a part puts it at that marker of `capture/marks.json`; a part without one starts at the step's next role marker. Each part's span lasts at least its voiceover, so the words stay on the action. After a new capture, check that the labels still exist (the build stops with the missing label).

- **Speed:** clicks and hovers play at 1x (brisk markers only for a short window around them). Moves between them, typing and page loads are faster. Each step lasts at least as long as its voiceover line, so no sentence is cut: a voice part can slow its footage down to 0.25x (only reached on held, still screens), and the build stops with an error when even that is too short. The fix is then a longer hold in the capture or a shorter line. The speed lane holds at most 512 points, so a long capture merges slightly longer pieces until it fits.
- **Overlays:** the info card (sized to its content and centred at the very top, max 1200px wide), the 12-step stepper directly under it, and the burned-in voiceover, one sentence at a time (bottom centre, below the frames). The device frames start under the stepper. The info card changes when another person acts inside a step (a `role` marker with its own caption), for example the admin's CV Review inside step 10.
- **Screen text:** the video shows every screen as captured. There are no masks, blurs or redactions: the bank details and the set-password link are readable. The only email addresses shown are `@example.test` test addresses.
- **Data:** the default capture (Phase A) uses local seeded data. If you run the capture against staging, the screens show the real staging values with no masks.
