# Demo video: player onboarding, closer setup to Video Highlights

A narrated walkthrough of the whole player onboarding flow, in 11 steps:

1. Closer setup: the closer registers the player with full payment (Pay in full, €2,500.00).
2. Letter email: one email with the Acceptance Letter and the login.
3. Letter PDF: the personal Acceptance Letter, with its money amounts in Courier.
4. Set password.
5. Payment: Terms of Service, then the wizard (plan, bank details, proof, review).
6. Proof sent.
7. Funds received: the admin checks the proof and records the payment.
8. You're in: the email, then Continue in the portal.
9. CV upload: the player uploads their own CV PDF; the admin opens it on CV Review and approves it.
10. Video highlights: the player sends two photos, a clip, a clip note and the on-screen label; the card shows In review.
11. What's next: on the admin's journey, Shortlist and Opportunities are the next locked steps.

It is made with HyperFrames only. `assets/` (raw footage, voiceover) and `out/` (the render) are not in git.

## Acceptance criteria

Every new recording must meet all of these. Check each one on the snapshots (`npx hyperframes snapshot`) and on the rendered file before it replaces the current video.

- [ ] Every step above is on screen, in order, under its stepper label: closer setup, letter email, Acceptance Letter PDF, set password, payment wizard (Terms of Service, plan, bank details, proof, review), proof sent, Funds received, You're in, CV upload with the admin's approval on CV Review, Video Highlights (In review), and what's next (Shortlist and Opportunities locked).
- [ ] Full payment only: the player is registered with Pay in full at €2,500.00. No caption or voiceover line mentions a split payment. (The Pay in full letter itself shows its "Split payment (quote)" box; that is the portal's letter, not demo text.)
- [ ] The letter's money amounts are in a monospace font (Courier) and are on screen long enough to read.
- [ ] Full bank numbers are masked on the payment screen and the review.
- [ ] The set-password token is never on screen (the email button's link is masked; the address bar is not recorded).
- [ ] The only email addresses on screen are `@example.test` test addresses.
- [ ] Each step lasts at least its voiceover line; no sentence is cut, and each sentence plays over the action it describes.
- [ ] The render is 1920×1080 at 30 fps, with AAC sound at about −16 LUFS (`ffmpeg -i out/onboarding-full.mp4 -af ebur128 -f null -`).
- [ ] `npx hyperframes check` reports 0 errors.

## Phase A: capture (local)

1. Portal: `pnpm dev` in `apps/portal` on port 3003 (`PORT=3003`), with `GHL_READ_ONLY=1` and `GHL_API_BASE=http://127.0.0.1:4599`. Start the GHL stub on that port with `pnpm --filter @fxp/portal verify:cv-stub`. Apply all migrations (`pnpm db:migrate:local`). The `payment_flow_v2` setting must be on, placeholder bank details must be stored, and the admin must be a funds reviewer (`seedSettingsSql` in `src/server/payment-flow-seed.ts`).
2. Acceptance Letter PDF: `npx wrangler dev --port 8787` in `apps/welcome-pdf`.
3. Mail frames: `python3 -m http.server 8765 --bind 127.0.0.1` in the mail folder (`MAIL_DIR`, default `/tmp/demo/mail`).
4. Mail builder: a temporary `apps/portal/scripts/.demo-mails.tmp.ts`. It builds `letterMail` (with the D1 invite link, token masked) and `youreInMail` with the portal's own code, and it fetches the letter PDF from `POST /letter`. It writes `letter.pdf` and `mails.json` (`{ letter, youre }`, each `{ to, subject, html }`) to `MAIL_DIR`. Create it for the run, delete it after, and never commit it.
5. Browser: a separate Helium with a new profile in `/tmp/helium-debug`, with only MultiLogin Tabs loaded (copy its folder from the Helium profile and remove `_metadata`):
   `open -n -a Helium --args --user-data-dir=/tmp/helium-debug --remote-debugging-port=9222 --start-fullscreen --no-first-run --disable-extensions-except=<MultiLogin dir> --load-extension=<MultiLogin dir>`
   - In the extension's options, turn on "Playwright / Automation API". A new profile has it off.
   - If the window does not open full screen, set it to the screen size with `Browser.setWindowBounds`.
6. Run `node capture/capture.mjs`. It writes `capture/marks.json` and `assets/raw.mp4`.
   - Inputs: `PASSWORD_FILE` (the local staff password, never printed), `CLOSER_EMAIL`, `ADMIN_EMAIL`, `SEED` (optional) and `SAMPLES_DIR` (optional, default `/tmp/demo/samples`).
   - The closer and admin accounts in the local database must have the password in `PASSWORD_FILE` (staff logins come from the root `.env`; write the file without printing it).
   - Start each run with only one blank tab open in that Helium. A tab left from an earlier run can be reloaded by MultiLogin during sign-in, and the run stops at step 1.
   - Faker makes a new player for each run: name, `<first>.<last>.<n>@example.test` and +1 202 555 01xx. The seed is in `marks.json`.
   - The letter's first page is drawn with `pdftoppm` (Homebrew `poppler`) at 160 dpi, so the Courier amounts stay sharp; without it the run falls back to `sips` (72 dpi).
   - `capture/samples.mjs` makes the player's CV PDF, two photos and an 8-second clip in `SAMPLES_DIR` at run time (macOS `qlmanage` and `sips`, and FFmpeg). They are test data and are never committed.

Afterwards, quit that Helium and stop the servers. Then delete `/tmp/helium-debug`, the frames, the mail files, the samples and the temporary mail builder.

## Phase B: compose, narrate, render

```sh
node scripts/voiceover.mjs   # assets/vo/step-<n>.wav from script.md, one sentence at a time (Kokoro af_heart, -16 LUFS)
node scripts/build.mjs       # index.html from capture/marks.json + assets/vo/lines.json
npx hyperframes check
npx hyperframes snapshot --at <times>
HF_SEGMENTED_CAPTURE=true npx hyperframes render -o out/onboarding-full.mp4 --fps 30 --quality looks --video-frame-format png
```

`index.html` is generated. Edit `scripts/build.mjs` or `script.md` and build again.

- **Disk:** a plain render keeps every captured frame until the end (about 1 MB a frame, roughly 10 GB for 5 minutes) on top of the extracted source frames (about 3.5 GB in `<tmpdir>/hyperframes-extract-cache-<uid>`). `HF_SEGMENTED_CAPTURE=true` encodes in segments and needs far less. Do not use `--start`/`--end` for this video: a range render goes through a plan with a 2 GB cap and fails. Delete the extract cache when you are done.
- **Voice timing:** in `script.md`, ` // ` splits a step's line into parts. `[[Marker label]]` at the start of a part puts it at that marker of `capture/marks.json`; a part without one starts at the step's next role marker. Each part's span lasts at least its voiceover, so the words stay on the action. After a new capture, check that the labels still exist (the build stops with the missing label).

- **Speed:** clicks and hovers play at 1x. Moves between them, typing and page loads are faster. Each step lasts at least as long as its voiceover line, so no sentence is cut: a voice part can slow its footage down to 0.25x (only reached on held, still screens), and the build stops with an error when even that is too short. The fix is then a longer hold in the capture or a shorter line. The speed lane holds at most 512 points, so a long capture merges slightly longer pieces until it fits.
- **Overlays:** the 11-step stepper (top left), the info card (bottom right) and the burned-in voiceover, one sentence at a time (bottom centre). The info card changes when another person acts inside a step (a `role` marker with its own caption), for example the admin's CV Review inside step 9.
- **Masks:** full bank numbers are masked from the boxes logged at capture. The set-password token never appears on screen. The only email addresses shown are `@example.test` test addresses.
