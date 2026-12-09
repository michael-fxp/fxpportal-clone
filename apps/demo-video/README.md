# Demo video: the whole player onboarding on staging, closer setup to the live portal

A narrated walkthrough of the whole player onboarding flow, recorded on the staging portal (`https://portal-staging.futxperform1.workers.dev`), in 16 steps (issue #483, demo-video 0.7.0). The order is the real one since issue #366: the CV and the footage open once the proof is sent, and the staff buttons wait for the funds. The film goes on past the team review to the end of onboarding: the edit, the player's review, Profile live, the live portal and an opportunity request. The demo player is a new-flow player; `/launch` and the migrated-player Home are not filmed.

1. Closer setup: the closer picks the lead from GHL (the form fills from it, issue #334), sets the date of birth (required), the positions (a blocked option is greyed out with its reason), the Price Book price (Two Window, €2,500.00, Pay in full), the offer expiry, the VAT question, the Pathway and the Acceptance Letter fields, and saves (a GHL write).
2. Letter: the Acceptance Letter email (the R2 copy of issue #361) and the PDF: dates in DD/MM/YYYY, the "what holds you back" table once, the investment and the bank details in full.
3. Set password: the welcome by first name, then the unpaid Home (redesigned since 0.6.0): Spot held with its countdown, the welcome video, Waiting for you inside (issue #362), the market line, the preview of each part of the portal and the contacts card (the closer by email, no WhatsApp button). The old journey tracker is no longer on this screen.
4. Payment: the wizard (plan €2,500.00 in full, bank details with the reference and the amount due, proof, review).
5. Proof sent: the "I sent … and agree" tick, Send proof, the invoice details, Verifying, the player's details, then CV and footage open at once (issue #366).
6. CV: no Rules step (issue #365), DD/MM/YYYY, a photo, the language levels (Basic, Conversational, Fluent, Native), About me with its live 200 to 400 count; the CV is generated; in CV Review the admin's Approve shows Waiting for funds.
7. Footage: the CV photo reused, the filming guide gate (issue #228: watch to the end, then tick), two clips with a running total past 2:00 (issue #367), the on-screen label from the CV, In review; in Videos the admin's button shows Waiting for funds.
8. Funds received: an Airwallex demo deposit (simulation API) with the payment reference; the portal matches it and sets Funds received; the admin's view and the evidence log, with the Airwallex payment line (EUR 2,500.00 received, accepted as paid in full). #448 links only converted deposits; the EUR happy path correctly shows no link.
9. You're in: the email, then the You're in screen.
10. Team review: the admin opens the CV PDF and approves it, Next sends the footage to an editor (changed to the demo editor), and the editor starts editing on the redesigned Editor Portal (#476).
11. Editing done: the editor's two-item sidebar (Editor's Task Board, Messages), the Editor Task Modal, the final video upload and the CapCut link, Send for final check; the admin's Final Check and Pass to player.
12. Player review: Home's Window ready score with the highlights video as the last row, the final video, Approve video; the editor's card moves to Done.
13. Profile live: after the approval, "You are live to clubs" (pack screen 07) shows once, then the live Home. The player's ring is never drawn at 100 (the first Home load at 100 opens this screen); the admin's ring at 100 shows in step 16.
14. Live portal: live Home (status, new opportunities), Market (stage timeline, markets), Opportunities (Fits me, Strong fit), Me (How clubs see you, Download CV, Share card) and its Membership link.
15. Opportunity request: the player ticks "I believe I meet the requirements" (#489) and sends the request; the staff mark it Sent to club on `/opportunities`; the player's Requested tab shows Sent to club.
16. What's next: the player's new stage (Being presented, stage 2 of 5) and the admin's journey at the end state.

It is made with HyperFrames only. `assets/` (raw footage, voiceover) and `out/` (the render) are not in git.

## Acceptance criteria

Every new recording must meet all of these. Check each one on the snapshots (`pnpm dlx hyperframes@0.9.70 snapshot`) and on the rendered file before it replaces the current video.

- [ ] Every step above is on screen, in order, under its stepper label: Closer setup, Letter, Set password, Payment, Proof sent, CV, Footage, Funds received, You're in, Team review, Editing done, Player review, Profile live, Live portal, Opportunity request, What's next.
- [ ] The capture ran on staging, and `/api/health` reported staging, ready and the same version as `main`.
- [ ] Closer setup shows the GHL prefill, the required date of birth, a blocked position greyed out with its reason, and the letter fields.
- [ ] The letter email has the R2 copy of issue #361 (no line asking the player to agree to the terms); the PDF shows DD/MM/YYYY dates and the fixes table once.
- [ ] Unpaid Home shows Spot held with its countdown, the welcome video, the Waiting for you inside cards and the portal preview.
- [ ] Full payment only: €2,500.00 in full. No caption or voiceover line mentions a split payment.
- [ ] After the proof, the CV and the footage open at once, and the staff buttons show Waiting for funds until Funds received.
- [ ] Funds received comes from an Airwallex demo deposit matched by reference (never set by hand or in D1).
- [ ] The CV step has no Rules step, uses DD/MM/YYYY, offers Basic, Conversational, Fluent and Native, counts About me live, reuses the CV photo for the footage, and the admin approves the generated CV.
- [ ] The footage step shows the filming guide gate (watched to the end, then ticked), the running total past 2:00, the label from the CV, In review, and the editor picking it up.
- [ ] Funds received shows the Airwallex payment on the evidence line. #448 links only converted deposits; the EUR happy path correctly shows no link.
- [ ] Team review and Editing done are filmed on the redesigned Editor Portal (#476): the two-item sidebar, the Editor Task Modal, and the card in Done after the player approves.
- [ ] The player approves the final video on camera; then the score reaches 100 and "You are live to clubs" shows.
- [ ] The live portal shows Home, Market, Opportunities (the staff-created fitting opportunity under Fits me), Me (club card, Download CV, Share card) and Membership.
- [ ] The opportunity request is filmed on both sides: the tick "I believe I meet the requirements" and Send request, Sent to club on `/opportunities`, and the Requested tab.
- [ ] No club name and no salary appear anywhere: the opportunity is made by hand, off camera, with made-up details (no division, no salary). The Opportunity Bank is not filmed.
- [ ] What's next shows the player's stage and the admin's journey at the end state.
- [ ] Screen text shows as captured: no masks, blurs or redactions (issue #460). A staging capture shows the real staging values unmasked: the demo accounts' gmail addresses, the bank details, Airwallex IDs and GHL contact IDs. Secrets never show: the staff password and the Airwallex API key are used off camera, and the GHL sync Settings card is not filmed.
- [ ] Every scroll is smooth (eased).
- [ ] The info card sizes to its content and sits centred above the stepper.
- [ ] Each step lasts at least its voiceover; no sentence is cut or sped up; captions are burned in at the bottom centre and match the words.
- [ ] The render is 1920×1080 at 30 fps, with AAC sound at about −16 LUFS (`ffmpeg -i out/onboarding-full.mp4 -af ebur128 -f null -`). No music.
- [ ] `pnpm run check` in this folder (HyperFrames check) reports 0 errors.

## Phase A: capture (staging)

The capture drives the staging portal with one headless Helium profile per role (`/Applications/Helium.app`, a throwaway `--user-data-dir` under `WORK_DIR`, CDP ports from 9251, never 9222). Staff sign in through the auth API, off camera.

Staging reads the production GHL location. Only the demo player's contact may be written, and only while GHL sync is on.

1. Health: `curl https://portal-staging.futxperform1.workers.dev/api/health` must report `"environment":"staging"`, `"ready":true` and the version of `apps/portal` on `main` (0.155.0 or later, so the tick text of #489 is on staging). If staging is behind, stop. A staging deploy restarts the Workers: do not capture during one.
2. Accounts on staging (create them with the `seed-admin@example.test` override; never the production logins in the root `.env`): a closer on the Main price list, an admin who is a funds reviewer (and may manage opportunities), and a staff editor in `highlight_editors` only, all with one password. The player is a GHL lead (a test address you own) with no registration on staging; each full take needs a new lead. New registrations must use the new flow (`payment_flow_v2` on), so Profile live and the live portal show.
3. Secrets: a private env file outside the repo (`STAFF_ENV`) with `DEMO_STAFF_PASSWORD` and the Airwallex demo keys (`AIRWALLEX_DEMO_BASE_URL`, `AIRWALLEX_DEMO_CLIENT_ID`, `AIRWALLEX_DEMO_API_KEY`, `AIRWALLEX_DEMO_EUR_GLOBAL_ACCOUNT_ID`). The capture reads them in its own process and never prints them. Never read or edit the repo's env files or `.env.keys`.
4. Filming guide: as the admin, set Settings > Payment settings > "Filming guide video" to a short test MP4 (20 s or less) on a stable https link. Clear it after the capture.
5. Mail builder: a temporary `apps/portal/scripts/.demo-mails.tmp.ts` that builds `letterMail` and `youreInMail` with the portal's own templates from the staging plan row (the capture passes it a JSON file). Create it for the run, delete it after, never commit it.
6. GHL write log: run `pnpm exec wrangler tail --env staging --format json > $WORK_DIR/tail.jsonl` in `apps/portal`. The capture checks each `ghl_write_sent_staging` path and stops if one names another contact. The tail can drop events, so check the player's activity log (Approvals, Evidence log) as well.
7. Run:

   ```sh
   WORK_DIR=/tmp/demo STAFF_ENV=<private env file> \
   CLOSER_EMAIL=… ADMIN_EMAIL=… EDITOR_EMAIL=… PLAYER_EMAIL=… \
   node capture/capture.mjs
   ```

   - `REHEARSE=1 GHL_SYNC=off` runs the closer form and stops before the save, with no GHL write.
   - Each phase is a checkpoint (`closer`, `letter`, `password`, `unpaid`, `payment`, `proof`, `ready`, `cv`, `footage`, `footage2`, `videos`, `funds`, `youre`, `review`, `editdone`, `playerreview`, `live`, `portal`, `request`, `next`). `RESUME=1 FROM=<phase>` records that phase again from its start. The invite link works once, so a resume after the password is set starts at `unpaid`; the proof is sent once, so a resume after it starts at `ready`; the footage is sent once, so a resume after it starts at `videos`. A resume of `payment` opens Home off camera first. `footage2` starts at the on-screen label: the guide counts as watched once per player, so a resume there refills the photos, clips and note off camera and keeps the recorded gate.
   - The portal only moves forward, so the new phases skip an action that is already done on a resume: `editdone` films the board and Final Check again once the final video is sent, `playerreview` skips Approve video once the video is done, `request` skips the request and Send to club once they are done. "You are live to clubs" shows once per player: a resume of `live` after it was seen films the live Home only (and the script line for it must change).
   - Opportunity (decision 5): before `portal`, the capture creates one opportunity as the admin through `POST /api/opportunities` (off camera, no screen): Germany, the plan's level tier, ST, trial, any passport, no division (so no club name) and no salary, then opens it. When `next` passes (or with `CLEANUP=1`, which runs no phase), it is closed and archived. The Opportunity Bank is not used.
   - GHL sync: the capture turns it on in Settings (as the admin, off camera, with the confirm) just before the closer saves, checks it before each writing step (renews it with less than 10 minutes left), and turns it off at the end and on any failure, then checks that the GHL sync tag is gone.
   - Lead search: the staging search engine holds a partial GHL load and GHL's phone search may miss the lead, so the closer's name and email suggestions are answered from the portal's own read-only GHL email lookup. Picking the match loads the lead for real.
   - Payment: the Airwallex demo simulation endpoint only (`/api/v1/simulation/deposit/create`), the full €2,500.00 with the plan reference. The capture waits up to 2 minutes for the portal to record it and stops if it does not.
   - Screen text: nothing is masked, blurred or redacted (issue #460, owner decision). A staging capture shows real staging values unmasked, including the demo accounts' gmail addresses, the bank details, Airwallex IDs, GHL contact IDs and the GHL sync tag in the staff top bar. Only the Next.js dev overlay is hidden. The letter PDF pages are drawn with `pdftoppm` (Homebrew `poppler`) as printed. The address bar is not recorded; the build draws its own from the captured URL.
   - `capture/samples.mjs` makes two photos, two 65-second clips (so the total passes 2:00) and the editor's 20-second final MP4 in `WORK_DIR` at run time. The CapCut item is a made-up `example.test` link. They are test data, never committed.

Afterwards: GHL sync off (check the tag is gone), clear the filming guide setting, delete the guide file, the mail builder, the mail files and the samples, and check that the staff-created opportunity is closed and archived (`CLEANUP=1` retries it). Check that the GHL write log names only the demo player's contact. Keep the staff accounts and the player on staging.

## Phase B: compose, narrate, render

```sh
node scripts/voiceover.mjs   # assets/vo/step-<n>.wav from script.md, one sentence at a time (Kokoro af_heart, -16 LUFS)
node scripts/build.mjs       # index.html from capture/marks.json + assets/vo/lines.json
pnpm run check               # pnpm dlx hyperframes@0.9.70 check
pnpm dlx --allow-build=esbuild hyperframes@0.9.70 snapshot --at <times>
HF_SEGMENTED_CAPTURE=true pnpm dlx --allow-build=esbuild hyperframes@0.9.70 render -o out/onboarding-full.mp4 --fps 30
```

The render can mix the voice below −16 LUFS. Measure it (`ffmpeg -i out/onboarding-full.mp4 -af ebur128=peak=true -f null -`); if it is lower, normalise the audio track only (two-pass `loudnorm=I=-16:TP=-1.5:LRA=11`, `-c:v copy`), so the picture and the voice timing stay as rendered.

`index.html` is generated. Edit `scripts/build.mjs`, `script.md`, or the reusable device-frame sub-compositions in `compositions/` (`macos-browser-frame.html`, `iphone11-frame.html`) and build again.

- **Disk:** check `df -h` first and delete `$TMPDIR/miniflare-*` folders older than an hour. `HF_SEGMENTED_CAPTURE=true` encodes in segments and needs far less disk than a plain render. Do not use `--start`/`--end` for this video. Delete the extract cache (`<tmpdir>/hyperframes-extract-cache-<uid>`) when you are done.
- **Voice timing:** in `script.md`, ` // ` splits a step's line into parts. `[[Marker label]]` at the start of a part puts it at that marker of `capture/marks.json`; a part without one starts at the step's next role marker. After a new capture, check that the labels still exist (the build stops with the missing label).
- **Speed:** clicks and hovers play at 1x (brisk markers only for a short window). Moves, typing and page loads are faster. A voice part can slow its footage down to 0.25x, never the voice; the build stops when even that is too short.
- **Overlays:** the info card (centred at the top), the 16-step stepper under it, and the burned-in voiceover, one sentence at a time (bottom centre). The info card changes when another person acts inside a step (a `role` marker with its own caption).
- **Screen text:** the video shows every screen as captured. There are no masks, blurs or redactions: the bank details, the set-password link and the staging IDs are readable.
