# Demo video: the whole player lifecycle on staging, from the closer's call to a request sent to a club

A narrated walkthrough of the whole player lifecycle, recorded on the staging portal (`https://portal-staging.futxperform1.workers.dev`, portal 0.224.0), in 19 steps (issue #682). Every player in it is a test player: the lead is a test lead in GHL (an `@example.test` address) and the player's account is a fresh `@example.test` address. `capture/capture.mjs` is also the strict end-to-end check of that flow: every step asserts the screen, the same screen after a reload, and the database (SELECT only), and a run fails on any console error, page error or unexpected response of 400 or more.

1. Closer setup: the closer searches a test lead on `/onboarding` (read-only), picks it, and the form fills from GHL and the pre-call form (there is no Nationality input, #658). The redesigned form (#705) keeps the contact details in the Edit player details modal: the lead's email is overwritten with a throwaway `@example.test` address, the country is set to the Philippines and the date of birth is added. The plan is a split EUR plan (€1,600.00 then €1,000.00) on the Price Book; the closer sets no second date. The payer's address goes in the optional, collapsed Billing details under the payer (#686). The level, goal, regions and struggles are tiles; the letter copy and the route are in the Edit acceptance letter & route modal.
2. Letter: the Acceptance Letter email and the PDF, with the split amounts.
3. Set password: the unified auth shell (#646), then the unpaid Home (Spot held, welcome video, Waiting for you inside, portal preview).
4. Payment: the wizard for the first payment (€1,600.00), the bank details with the reference, the second payment date the player picks (tomorrow to 6 weeks, issue #186), proof, review.
5. Proof sent: the tick, Send proof, the invoice details (every field known from the closer's Billing details, so a short summary with the address tagged "from your call", an Edit link and an unticked confirm box, #686), the player's details, then CV and footage open at once.
6. CV: the FXP CV form (height and weight are numbers, #622), sent to the team (For Review); CV Review opens on the Generate & Upload CV card (the CV Generator link and the PDF upload, #695) while the funds are still out (only the player's own Approve waits for them, #366).
7. Payment 1: a simulated EUR deposit of €1,600.00 in the Airwallex Sandbox with the plan's payment reference. Staging receives `deposit.settled`, records it (`source = 'airwallex'`) and sets Funds received. Nobody ticks it. The review (`/approvals/<id>`, #656, #690) shows Funds received, the €1,000.00 still due on the date the player picked, and the Airwallex payment in the Activity history.
8. You're in: the email, then the You're in screen.
9. CV Generator (#675): the admin's `?cv=` link opens the live generator (the production website's page, loaded only to fill from the link), exports the PDF in the browser, and uploads it (Sent to Player).
10. CV approved (#653 to #655): the player's bell (in the top bar of Messages: before the profile is live no other page draws it, #563), Ask for a change (note only), the admin's revised PDF (in the generator the About me is shorter and the second club is added), the bell again, Approve (the player's own approval sends the approval email, not a bell notice); the hosted `/cv/<contactId>` page answers.
11. Footage: the filming guide gate (#228), two clips past 2:00 (#367), the on-screen label, In review; Next is open in Videos.
12. Team review: Next sends the footage to the next editor in turn (round robin, #696); on the card the admin hands it to the demo editor, who starts editing.
13. Editing done: the Editor Portal (#476), the five deliverables (#699: the final video, a made-up CapCut share link, the IG Reel, the IG Thumbnail and the YouTube Cover), Send for final check, the admin's Pass to player.
14. Player review: the final video, Approve video; "You are live to clubs" shows once, then the live Home.
15. Shortlist (#297, #598, #701): the upload-to-YouTube step under the approved video (`shortlist_v1`: the files, the link, I've uploaded it), the €1,000.00 still owed on its agreed date, the Shortlist card says Not shortlisted: balance outstanding, and opportunity requests are locked (Plan not fully paid).
16. Payment 2: a second simulated deposit of €1,000.00 with the same reference; the plan is Paid in full (club outreach starts), the card says Not shortlisted: form not submitted, and the lock opens.
17. Shortlist form (#702): Home's card opens `/player/shortlist`; the player is a free agent with no visa (no club name on camera), picks the available date and the country preferences, the video link comes from the YouTube step, and Submit; the admin's card says Shortlisted. The portal opens the form only once the plan is paid in full, so it follows Payment 2.
18. Opportunity request: the live portal (Home, Market, Opportunities, Me, Membership), then the player's request (#489) and Sent to club on `/opportunities`, the Requested tab.
19. What's next: the player's Stage 2 (Being presented) and the admin's journey at the end state.

It is made with HyperFrames only. `assets/` (raw footage, voiceover) and `out/` (the render) are not in git.

## Acceptance criteria

Check each one on the capture's summary, the snapshots (`pnpm dlx hyperframes@0.9.70 snapshot`) and the rendered file before the video replaces the current one. The capture's own checks cover the first seven (see Phase A).

- [ ] Every step above is on screen, in order, under its stepper label (Closer setup, Letter, Set password, Payment, Proof sent, CV, Payment 1, You're in, CV Generator, CV approved, Footage, Team review, Editing done, Player review, Shortlist, Payment 2, Shortlist form, Opportunity request, What's next).
- [ ] Staging only (issue AC 1): the capture refused a URL that is not staging, a `/api/health` that is not staging, ready and on the version of `apps/portal` on `main`, and a GHL sync switch that is on, before any write. The lead's email was overwritten with a throwaway `@example.test` address before Save; nothing was written to GHL.
- [ ] The lead search found a test lead (the capture refuses a first match whose address is not `@example.test` or `chpecson+…`), the form filled from it, no Nationality input, and the save made a split EUR plan with an invite link and a letter snapshot (AC 2).
- [ ] Payment 1 settled through staging's own webhook: `plan_payments.source = 'airwallex'`, `airwallex_deposits.state = 'recorded'`, `funds_received_at` set with nobody ticking it; `/approvals/<id>` shows the Airwallex evidence line and the remaining €1,000.00 (AC 3).
- [ ] The CV loop: the generator export, the player's bell notices, a note-only change request, the revised PDF (shorter About me, second club; its content differs from the first PDF once the export's date and ID are left out), Approve, and the hosted CV page (AC 4).
- [ ] The footage step, the editor, Final Check, the player's approval, "You are live to clubs" once, and the YouTube link saved (AC 5).
- [ ] Opportunity requests were locked while Payment 2 was owed; Payment 2 settled, the plan is Paid in full (club outreach started), the player sent the Shortlist form and the Shortlist card says Shortlisted, the player requested the opportunity and the staff marked it Sent to club (AC 6).
- [ ] Zero console errors, zero page errors and zero unexpected responses of 400 or more in the whole run; the teardown left no row and no R2 object of the run (AC 7).
- [ ] `script.md` anchors all resolve, no footage slows below 0.25x, the render is 1920×1080 at 30 fps with AAC sound at about −16 LUFS, and `pnpm run check` in this folder reports 0 errors (AC 8).
- [ ] The Airwallex Sandbox key file exists outside the repo with mode 600, the capture refuses to run without it and refuses any base URL but the demo API; no log, screenshot, video, commit or PR shows the key (AC 9).
- [ ] Screen text shows as captured: no masks, blurs or redactions (owner decision, issues #460 and #682). Only test players appear: the test lead and the throwaway player account.
- [ ] No club name and no salary appear anywhere (the opportunity is made by hand, off camera, with made-up details).
- [ ] Every scroll is smooth; the info card sizes to its content and sits centred above the stepper; each step lasts at least its voiceover and no sentence is cut or sped up.

## Phase A: capture (staging)

The capture drives the staging portal with one headless Chromium-family profile per role (`BROWSER`: Helium on macOS by default, `/usr/bin/google-chrome` on Linux; a throwaway `--user-data-dir` under `WORK_DIR`, CDP ports from 9251, never 9222). Staff sign in through the auth API, off camera. Use Node 22.

### What it refuses (before any write)

- A `PORTAL_URL` that is not exactly `https://portal-staging.futxperform1.workers.dev` (`guards.mjs`).
- A `/api/health` that does not say `environment: staging`, `ready: true` and the version of `apps/portal` in the checkout it runs from (main).
- A GHL sync switch that is on (a `ghl_staging_writes` row in `portal_settings`, or Settings > GHL sync on). Staging reads the production GHL location, so nothing may be written there. The lead search is read-only.
- A missing `payment_flow_v2` or `shortlist_v1` setting, a first lead match that is not a test lead (`isTestAddress`: `@example.test` or `chpecson+…@gmail.com`), or a chosen lead that already has a registration on staging.
- For the Airwallex phases: no sandbox key file (`AIRWALLEX_SANDBOX_ENV_FILE`, mode 600, `AIRWALLEX_SANDBOX_CLIENT_ID` and `AIRWALLEX_SANDBOX_API_KEY`), or any base URL but `https://api-demo.airwallex.com` (`airwallex.mjs`). The key is read in the capture's own process and never printed.
- The staging D1 is read with SELECT only (`isReadOnlySql`); the single write is the teardown's.

### Setup

1. Health: `curl https://portal-staging.futxperform1.workers.dev/api/health` must report staging, ready and the version of `apps/portal` on `main`. A staging deploy restarts the Workers: do not capture during one.
2. Accounts on staging: a closer on the Main price list, an admin who is a funds reviewer (and may manage opportunities), and a staff editor in `highlight_editors` only, all with one password. Settings: `payment_flow_v2` on, `shortlist_v1` on, GHL sync off. The player is a throwaway `demo-player-<hex>@example.test` address (`PLAYER_EMAIL`); if staging's mail guard breaks the flow for it, use the owner's `chpecson+demo_player<n>@gmail.com` and say so in the PR. The lead's own address never receives mail. With GHL read-only the portal writes no contact: the registration's contact ID is a local `skip…` placeholder and the picked lead is kept on the plan (`payment_plans.lead_contact_id`).
3. Secrets: `STAFF_ENV` is a private env file outside the repo with `DEMO_STAFF_PASSWORD`; the Airwallex key file is `AIRWALLEX_SANDBOX_ENV_FILE`. Never read or edit the repo's env files or `.env.keys`.
4. The Airwallex Sandbox account's webhook must point at staging (`deposit.settled`). The deposits go into the EUR global account named in the key file (`AIRWALLEX_SANDBOX_EUR_GLOBAL_ACCOUNT_ID`, not a secret; a key scoped to Deposits read and Simulations write cannot list the accounts). Owner decision, 21 Dec 2026: that account's IBAN ends differently from the bank details staging's Payment wizard shows, and staging's bank settings stay as they are; staging matches each deposit by the plan's payment reference, not by account, so the capture records the two endings (`state.json`) and never compares them. What it does prove for each deposit: staging read it back (`airwallex_deposits.state = 'recorded'`) and recorded the payment with `source = 'airwallex'`. The simulation sends the plan's payment reference as `reference`, which is the deposit's reference that staging reads back (without it the sandbox writes "test" and staging ignores the deposit: "No FXP reference"); `statement_ref` must be unique per deposit, so it is not sent. The sandbox answers PENDING and settles the deposit a moment later; a resume never sends a deposit for a payment already recorded. Staging reads the deposit back once, when `deposit.settled` arrives, and runs no payment cron, so a read-back that was not settled yet stays `received` for good: the capture waits 6 minutes, then says so, and `RESUME=1 FROM=<phase>` sends a fresh deposit (the stuck one is in `state.json` and goes in the teardown).
5. Cloudflare access for the teardown and the D1 reads: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the shell (or wrangler's own login).
6. Run:

   ```sh
   WORK_DIR=/tmp/demo STAFF_ENV=<private env file> AIRWALLEX_SANDBOX_ENV_FILE=<key file> BROWSER=<browser> \
   CLOSER_EMAIL=… ADMIN_EMAIL=… EDITOR_EMAIL=… LEAD_QUERY="<name of a test lead in GHL that is not onboarded>" \
   node capture/capture.mjs
   ```

   - `REHEARSE=1` runs the closer form (lead search, prefill) and stops before the save, with every write aborted.
   - Footage is encoded into `WORK_DIR/assets` (a rehearsal's into `WORK_DIR/rehearse/assets`). Only a whole run that passed copies it into `assets/`, with `capture/marks.json`; a failed run, a partial run or a rehearsal leaves the film as it was.
   - `UNTIL=<phase>` stops after that phase (a partial run: no `marks.json`; the teardown runs once the phases up to it are verified). `SKIP=<phase>,<phase>` leaves phases out of a partial run, to rehearse later phases while a step they depend on cannot run (it never writes `marks.json` either).
   - Each phase is a checkpoint: `closer`, `letter`, `password`, `unpaid`, `payment`, `proof`, `ready`, `cv`, `cvreview`, `pay1`, `youre`, `generator`, `bell`, `footage`, `footage2`, `videos`, `review`, `assign`, `editdone`, `finalcheck`, `playerreview`, `live`, `shortlist`, `pay2`, `shortlistform`, `portal`, `request`, `next`. `RESUME=1 FROM=<phase>` records that phase again from its start. The portal only moves forward, so a resume skips an action that is already done (the invite link works once, a proof or a deposit is sent once, "You are live to clubs" shows once).
   - `NO_TEARDOWN=1` keeps a good run's rows. A failed run keeps its rows for `RESUME=1`; `CLEANUP=1` runs no phase and tears down what `state.json` says the run made.
   - `capture/samples.mjs` makes two photos, two 65-second clips and the editor's 20-second final MP4 in `WORK_DIR` at run time. The CV Generator PDFs are made in the browser and kept in `WORK_DIR/cv`. For the change request the admin makes the About me shorter and adds the second club in the generator; the run checks the preview and that the second PDF's content differs from the first (the export's date and ID left out). The CapCut item is a made-up `example.test` link.
   - The mail builder `capture/mail-builder.ts` is copied to `apps/portal/scripts/.demo-mails.tmp.ts` for a moment (the portal's `@/` imports resolve only there) and deleted at once.
   - The filming guide: the capture sets Settings > Payment settings > "Filming guide video" through the admin's own API and puts the old value back in the teardown.
   - The CV Generator page (`futxperform.com/pages/admin-cv-generator-2026?cv=…`) is the production website's. The capture loads it to fill from the link and to export the PDF in the browser, and checks every request of that tab for the player's name (only the store's own analytics may hold it, see below). The link itself carries the player's CV answers in the query string, so loading the page sends them to that website once, as the admin's own click on Open does.

### What it checks (AC 7)

Every step calls `expect(label, ok)`: the screen, the same screen in a second, unrecorded tab after a full reload (`fresh`), and a SELECT of the column the PRD names (`plan_billing` and `invoice_details` (the closer's address reaches the invoice, #686), `plan_payments.source`, `funds_received_at`, `club_outreach_started_at` (fully paid; `paid_in_full_at` is only the player's "I paid in full" choice), `shortlist_forms.submitted_at`, `player_cvs.status`, `player_videos.status`, `opportunity_requests.status`). A false check stops the phase. After every phase the portal's console errors, page errors and responses of 400 or more are drained and classified; anything outside the allow-list below fails the phase.

| Allowed response or error | Where | Why |
|---|---|---|
| `GET /api/auth/get-session` 401 (and the browser's echo of it) | signed-out pages | the set-password page asks for a session once and is told there is none |
| `POST /api/web-vitals` 401 or 403 | signed-out pages | the beacon is refused while no session cookie fits it |
| `GET … ERR_ABORTED` (a cancelled GET only) | any page | the browser cancels a GET the page no longer needs when it navigates away or closes a modal; a cancelled POST, PUT or PATCH is never allowed |
| `POST` or `PUT` of a player write (any `/api/player/…` path: the proof, the invoice details, the CV, the footage, the decisions, the YouTube link, the Shortlist form, the request) and `/api/notifications/read`: `answered 2xx then net::ERR_ABORTED` | player pages | the page reloads or navigates as soon as the server has answered OK, before it reads the body, so the browser reports the finished write as cancelled; the run saw the 2xx first, and the step's database check proves the save. The same write with no answer, or with a 4xx or 5xx, fails the phase |
| `PATCH /api/opportunity-requests/<id>`: `answered 2xx then net::ERR_ABORTED` | `/opportunities` | the staff's Sent to club refreshes the page as soon as the PATCH answers OK; the same reasoning and limits as the row above, and the step checks `opportunity_requests.status` |
| `POST`, `PUT` or `DELETE /api/videos/<id>/<action>` and `/api/videos/<id>/items/<item>`: `answered 2xx then net::ERR_ABORTED` | Videos, Editor's Task Board | the board reloads the card as soon as a save (assign, start, a deliverable, final check) answers OK; the same reasoning and the same limits as the row above |

Requests to other hosts (the CV Generator page, the local mail view) are not the portal's and are not counted; their failures never fail a phase. The generator tab is watched for something else: every request of that tab is looked at for the player's name (as typed, or percent-encoded once or twice). Only the store's own storefront analytics on `futxperform.com` (`POST /.well-known/shopify/monorail/…`, `POST /api/event/collect`) may hold it, because they record the page address, which carries the answers, exactly as when an admin clicks Open; any other host or path fails the step.

### Teardown (AC 7)

At the end of a whole run (or with `CLEANUP=1`) `teardown.mjs` removes what the run made and nothing else. Its targets are the ids the run wrote to `state.json` (the registration, the plan, the throwaway player account, the Airwallex deposits, the opportunity), never a pattern. The SQL comes from the database's own schema (every id-like column and every foreign key), children first, the account last. The lead's GHL contact ID is not a target: the tables that already held a row for it before the run (found before the first write) are left alone, and after the teardown the capture checks that no other table names it. Rows keyed by something else (an email, a rate-limit bucket) are not looked at. The R2 folders of the run's ids in `portal-files-staging` are emptied, and so is the player's public CV photo (`cv-photos/<uuid>.<ext>`, an exact key read before its row goes). The filming guide setting is put back (a failing check), and the staff accounts stay. The player's account is a target only because the pre-flight refused an address that already had one. It refuses a state whose contact id is not the run's own `skipped-…` placeholder (or is the lead's), whose ids are not id-shaped, or whose photo keys are not `cv-photos/<uuid>.<ext>`. It then checks that no id column names the run's ids and no R2 object is left. A run with an unexpected error, even one logged after the last phase, keeps its rows for `RESUME=1`; `CLEANUP=1` removes them.

## Phase B: compose, narrate, render

```sh
node scripts/voiceover.mjs   # assets/vo/step-<n>.wav from script.md, one sentence at a time (Kokoro af_heart, -16 LUFS; the kokoro-tts CLI on Linux)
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
- **Overlays:** the info card (centred at the top), the 19-step stepper under it, and the burned-in voiceover, one sentence at a time (bottom centre). The info card changes when another person acts inside a step (a `role` marker with its own caption).
- **Screen text:** the video shows every screen as captured. There are no masks, blurs or redactions: the bank details, the set-password link and the staging IDs are readable.
