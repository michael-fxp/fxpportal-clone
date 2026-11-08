# Plan: CV Upload workflow in the portal

Status: built, not deployed (6 Nov 2026; merged with main and updated 7 Nov 2026, portal 0.3.28, migration 0022 not applied to production; staging runs it from the combined build). The link step is not on this branch. See **As built**. Owner answered 6 Nov 2026; see **Decisions**. Decision 2 was free text and is marked `fits feedback, check`.

Source: Confluence [1 - CV Upload](https://chpecson.atlassian.net/wiki/spaces/SD/pages/5668873/1+-+CV+Upload).

A player uploads their own CV or has one made through the CV Generator. An admin checks it and uploads the PDF, the player approves or asks for changes, and the approved CV opens for the player after signing in. The portal link follows after `0077` part 1. The player then moves on to video.

Replaces `0029` section 7 where they differ. Branch `feat/0075-cv_upload_workflow`. Size large.

## Current state

Paths are under `apps/portal`. Read from the worktree on 6 Nov 2026.

- **No CV workflow.** The portal only shows a CV link from GHL: `cvUrl` in `src/lib/players.ts:18`, and the Assets tab in `src/components/player-detail.tsx:110`. Admins and players share that one tab.
- **`cvUrl` is loose.** It reads six field labels (`players.ts:18`), so it isn't always an approved CV.
- **Next Action reads GHL.** `nextActionFor` and `playerNextAction` (`src/lib/player-detail.ts:136,163`) say the CV is missing whenever `cvUrl` is empty.
- **Old code is gone.** `apps/legacy-admin` was removed in `13cdb95`. Read its `js/cv-review.js` from git history if needed; do not restore it.
- **Generator is outside this repo.** The portal can't change it or the GHL form. `futxperform.com/pages/admin-cv-generator-2026` (`0029`) is the admin's editor: legacy mail called it "the prefilled CV editor" and legacy code treated it as "the admin's primary action". The player-facing form address is not in the repo.
- **Status storage is decided:** D1, one table per status family (owner, 26 Oct 2026, see `0030`).
- **Base statuses can't be mapped from the repo.** `0030` says Base defines 5, but no doc lists them. `0021` and `0029` name 4 (For Review, Sent to Player, Approved by Player, For Revision). `0030` lists 7 legacy ones.
- **Player side:** `/player` shows the player's own Player Detail with Overview, Assets and Activity (`0073`). `resolveOwnContact` (`src/server/own-contact.ts`) finds the contact from the session and refuses one whose email differs from the account's, so a guardian's or sibling's contact is already kept out. Same pattern: `src/app/api/player/guardian/route.ts`.
- **Staff data:** `PlayerDetail` is a client component, so `toPlayerView` (`src/lib/player-detail.ts:175`) strips staff-only values on the server.
- **Files:** the private R2 bucket `PORTAL_FILES` holds receipts and Welcome PDFs. `src/lib/receipt.ts` allows PDF, PNG, JPEG and WebP. `src/server/welcome-files.ts` serves Welcome PDFs, with no sign-in, the random ID as the credential and a 30-day expiry, so it's a model for headers and key checks only.
- **Email:** portal mail uses `src/lib/email-layout.ts` (`0069`). Outside production it only goes to the Resend test inbox (`0072`).
- **GHL writes:** `setProgramStatus` and `updateContact` (`src/server/ghl.ts`) can set a custom field. None targets the CV field. `GHL_READ_ONLY` skips all writes.
- **Migrations:** the last is `0019`; 0015 to 0017 are gaps on purpose. This plan uses `0022`, because plan 0076 holds `0020` and `0021` (see **As built**).
- **Framing:** nothing in the repo stops the portal showing a third-party frame. `next.config.ts` has no `headers()`, there is no middleware, proxy or `_headers` file, and no page sets a CSP or `X-Frame-Options`. The only CSPs are on two file responses (`src/server/player-approvals.ts:253`, `src/server/welcome-files.ts:12`), and they don't apply to pages. The only frames today show our own PDFs (`surfaces.tsx`, `file-thumbnail.tsx` in the design system). Headers added in the Cloudflare dashboard can't be seen from the repo.
- **Documents tab:** on the admin Player Detail, coming soon only (`src/lib/player-detail.ts:17`, `src/components/player-detail.tsx:61`). Social Media also uses `ComingSoon`, so that component stays.

## Scope

**In**

- Player chooses to upload their own CV or create one with us, on the Assets tab.
- Own-CV step: explain that partners will see their CV, show a sample image of ours, then Continue or switch to the generator.
- The GHL CV generator shown in a frame inside the portal (decision 2).
- A failed quick check: the admin adds a note, the player is emailed, and they upload again or use the generator (decision 3).
- "Replace my CV" for a player who has only an old GHL link (decision 7).
- Admin CV Review view: player name, CV review link and ready CV, with a quick check for uploaded CVs.
- Admin PDF upload, player notification, and the PDF on the player's Assets tab.
- A signed-in route to open a CV PDF, for the player and the admin.
- Player approves, or asks for a revision with a note. No limit on revisions.
- CV status and history in D1, and Next Action that reads them.
- Remove the Documents tab from the Player Detail page.
- Tests, README, `PLAN_STATUS.md`, portal version bump.

**Deferred to after `0077` part 1 (link step), not on this branch**

- The approved CV link, the GHL write-back (decision 8) and the link for own CVs (decision 9). See **Build order**.

**Out**

- Changing the hosted generator or the GHL form.
- The DOB defect in `0029` section 7, which needs its own trace.
- Importing existing CV state from GHL (a `0030` follow-up).
- A GHL webhook for `for_review`.
- Reopening an approved CV. `0077` covers re-upload.
- Video and Shortlist (`0076`, `0077`).

## Decisions already made

Answered by the owner on 5 Nov 2026 while writing the Confluence page.

| Question | Answer |
|---|---|
| What the own-CV note means | Partners see the player's CV, and the player also gets a preview of ours |
| Delete Documents | Remove the Documents tab from the Player 360 page |
| Uploaded CV | Quick admin check, then Done |

## Build order

The order is circular. `0077`'s public route serves "approved CV only", so it reads `player_cvs`, while the link here needs `0077`'s player ID.

1. `0075` data and workflow (this branch).
2. `0077` part 1, which has its own open questions 1, 2, 3 and 6 and a backfill of about 263 contacts.
3. `0075` link step.

Decision 1: ship step 1 now. Steps 2 and 3 are not on this branch. `0076` and `0077` part 2 come after.

## Approach

**Data: `migrations/0022_player_cvs.sql`**

- `player_cvs`: `contact_id` (primary key, the GHL contact ID), `player_account_id`, `player_name`, `source` (`own` or `generated`), `status`, `file_key`, `file_name`, `review_url`, `approved_at`, `created_at`, `updated_at`.
- `player_name` is a copy taken when the row is made, so the queue needs no GHL read per row.
- `player_cv_events`: `contact_id`, `actor_account_id`, `from_status`, `to_status`, `note`, `created_at`. Keeps revision notes and history.
- No row means `not_started`. A row is made at the player's first choice, so there is no backfill.
- The migration's status `CHECK` lists the seven stored statuses: every row of the table below except `not_started`, which has no row. Get it right first time, because changing a `CHECK` later means rebuilding the table (`0019`). `player_cv_events.from_status` can still be `not_started`.

**Statuses**

| Status | Admin label | Meaning | Next | Who moves it |
|---|---|---|---|---|
| `not_started` | Not started | No choice yet | `own_check`, `form_sent` | Player |
| `own_check` | Own CV check | Own CV uploaded, waiting for the quick check | `approved`, `own_failed` (note required) | Admin |
| `own_failed` | Check failed | Admin sent a note; the player acts next | `own_check`, `form_sent` | Player, by uploading again or choosing the generator |
| `form_sent` | Form sent | Player chose the generator and has the form in the portal. It doesn't mean the form was filled | `for_review` | Admin |
| `for_review` | For Review | Admin is checking and preparing the PDF | `ready_for_player` | Admin, by uploading the PDF |
| `ready_for_player` | Sent to Player | PDF uploaded, player notified | `approved`, `revision_requested` | Player |
| `revision_requested` | For Revision | Player sent a note | `ready_for_player` | Admin, by uploading the PDF |
| `approved` | Approved | Done | None | |

- Put the allowed moves, by actor, in one pure function in `src/lib/cv.ts`. An admin can't approve for a player, and a player can't pass their own check.
- Enforce on the server. Each move is one D1 batch: `UPDATE ... WHERE status = <expected>` plus the event, so a double click or a stale page changes nothing and gets a 409.
- The labels reuse the words in `0021` and `0029`.
- **Count:** decision 4 chose "the plan's seven", meaning this plan's own list with no Base mapping. Decision 3 adds `own_failed`, so the table has eight rows. The mapping task is dropped. The stored count is seven only because `not_started` has no row; that is a coincidence, not the seven the owner picked.

**How a generated CV reaches the admin**

The form lands on GHL, and the portal doesn't get a signal. The frame doesn't change that: it is another site's page, so the portal can't read it or see it submitted, and adds no webhook or message listener. `form_sent` is set when the player chooses the generator, not when they send the form.

The admin learns the form was filled the way they do today, from GHL's form notification, then moves the player to `for_review` by hand from CV Review. They may paste the CV review link (the prefilled editor address from that notification). Check it with `safeUrl`.

**CV form in a frame** (decision 2)

- **Setting:** `CV_FORM_URL`, one address per environment, encrypted in `.env.staging` and `.env.production`. Add it to `.env.example` and to `OPTIONAL` in `tests/env-files.test.ts`, whose exact-list check fails otherwise. It must pass `safeUrl` and be `https` (a local run may use `http`). Otherwise it counts as unset, and the choice is refused with no status change.
- **Showing it:** the CV card on the Assets tab shows the frame while the status is `form_sent`. Add a small frame component to the design system, because `AGENTS.md` keeps UI there. `src/server/player-detail.ts` gives the player's view the address only in that status, so a reload shows the form again. Admins don't get it.
- **What the frame gets:** the address exactly as set. Add no contact ID, email or session to it, so the player types their own details.
- **Frame attributes:** `title`, `referrerPolicy="no-referrer"`, and `sandbox="allow-forms allow-scripts allow-same-origin allow-popups"`, with no `allow-top-navigation`, so the form can't move the portal's page. Loosen `sandbox` only if the real form fails with it, and record why.
- **Link under the frame:** always show "Open the form in a new tab", to the same address. The portal can't detect a refused or broken frame, so this is also the fallback in **Risks**.
- **Portal headers:** nothing has to change today, because no header blocks a frame (see **Current state**). Don't add a CSP on this branch. If a site-wide CSP is added later, here or in the Cloudflare dashboard, it must allow this address in `frame-src`. The staging check confirms it.

**Player routes** (account from the session, `resolveOwnContact`, `requireSameOrigin` on writes, same shape as the guardian route)

- `POST /api/player/cv/choice`: moves to `form_sent` from no record or `own_failed`, and answers with the form address for the frame.
- `POST /api/player/cv/upload`: multipart, PDF only, moves to `own_check` from no record or `own_failed`.
- `POST /api/player/cv/decision`: `approve`, or `revise` with a required note of at most 2,000 characters.
- `GET /api/player/cv/file`: opens their own PDF. Add `/^player\/cv\//` to `OWN_ACCOUNT` in `tests/player-access.test.ts`.

**Admin routes and screen** (admins only, decision 5)

- `/cv-review`: the queue, sidebar item in `src/lib/nav.ts`, with its breadcrumb in `breadcrumbsFor`. Default view is rows needing an admin; a second view shows all.
- `/cv-review/[id]`: name, status, CV review link, PDF, upload, actions and history (`Timeline`), like the `/approvals/[id]` page.
- `POST /api/cv-review/[id]/status`, `POST /api/cv-review/[id]/file` (multipart) and `GET /api/cv-review/[id]/file`. `[id]` must pass `CONTACT_ID`.
- Check the session before reading a body, because the access tests call every route without a real multipart body.

**Server modules**

- `src/server/cv.ts`: reads and moves, with a `CvError` like `GuardianError`. `src/server/cv-files.ts`: store and serve.

**Files**

- Key `cv/<contact id>/<32 hex>.pdf` in `PORTAL_FILES`; the player's file name is never in the key.
- Add `checkCvFile` to `src/lib/cv.ts`: PDF only by name, type and first bytes. Reuse `sniffReceipt` and the 10 MB limit from `receipt.ts`, with its own messages, because `checkReceiptFile` also allows images.
- Store the file, then write D1; delete the file if D1 fails, as receipts do. Older PDFs stay in the bucket, unserved. No lifecycle rule on `cv/`.
- Serving copies `welcome-files.ts` for its key check and headers (`inline`, `private, no-store`, `noindex`, `nosniff`), with a session in place of the random ID and no expiry.
- A player gets a 404 for their PDF until there is one to show them.

**Player Detail**

- Add `cv` to the `PlayerDetail` type, composed in `src/server/player-detail.ts`. `toPlayerView` removes `review_url`, event actors and history, and keeps status, source, latest note and whether a PDF exists.
- Assets tab: a CV card from `src/components/cv-card.tsx` (`Card`, `Button`, `Alert`, `UploadDropzone`, `Icon`). The player gets the actions; the admin gets status and a link to `/cv-review/[id]`.
- **Old GHL link, no record (decision 7):** the player keeps Open CV to the old link and gets a "Replace my CV" action, which shows the same upload-or-generator choice. No new CV is required of them.
- **Old GHL link during a replacement:** the old link stays beside the flow until the new CV is approved. Then the D1 CV wins on the Assets tab. In every other case a D1 record wins over GHL `cvUrl`.
- **Approved before the link step (decision 1):** an Approved label and an Open CV button that opens the PDF through the signed-in route. No public link exists on this branch.
- **Own-CV step (decision 6):** one sample image in `apps/portal/public`, supplied by the owner. That folder is public, so it must show a made-up player only.
- Notices go under the button that triggers them.

**Next Action**

Both functions take the CV state. Payment and approval tasks still come first.

- `nextActionFor`: `own_check`, `form_sent`, `for_review` and `revision_requested` give "CV to review" with a link to `/cv-review/[id]`. `ready_for_player` and `own_failed` give "Waiting on the player".
- `playerNextAction`: no CV and no record gives "Add your CV", with a button to the Assets tab. `ready_for_player` gives "Review your CV", same button. `own_failed` gives "Your CV needs a change" and `form_sent` gives "Complete your CV form", same button, because the portal can't tell whether the form was sent. Others say it's with the team. Never a link to a staff page.
- Approved, or a kept GHL link, counts as not missing. Change the old "Add the link to the player's GHL record" and "Send it to the FutXPerform team" wording.

**Email** (`src/lib/cv-mail.ts`, on `email-layout.ts`)

- Upload to `ready_for_player` emails the player a button to `APP_URL/player?tab=assets`, to the contact's GHL email.
- A failed check emails the player the same button, and says a note is waiting. The note itself stays in the portal.
- Send through the one mailer, so the guard in `src/lib/mail-guard.ts` applies. Outside production it refuses any address but the Resend test inbox.
- A failed email doesn't undo the move. The admin sees it under the upload button, as with the approval notice.
- No new email to admins; the queue is their signal.

**Documents tab**

- Remove it from `DETAIL_TABS` and remove the `documents` line at `src/components/player-detail.tsx:61`. Keep `ComingSoon`. The old `?tab=documents` falls through to Overview by itself.
- Update `tests/player-detail-ui.test.ts:54,57,99,105,123`, `tests/player-detail.test.ts:197,198`, `e2e/80-players.spec.ts:84,94`, the "seven tabs" comment at `src/components/player-detail.tsx:26` and `README.md:35`.

**Link step (deferred to after `0077` part 1, not on this branch)**

- Built from `APP_URL`, never a fixed `portal.futxperform.com`, or staging links will be wrong. The path follows `0077` (its question 1 may change the format).
- Decision 8: add a GHL write that targets the field labelled exactly `Approved CV Link`. Don't use `defs.cvUrl[0]`, which can match another of the six labels. If the field is missing, log it and keep the approval.
- Decision 9: an own CV gets the same link format, served from the file the player uploaded.

**Tests**

- New: `tests/cv.test.ts` (moves, actors, file check), `tests/player-cv-api.test.ts` (from `player-guardian-api`, fake mailer).
- Update: `player-access`, `closer-access`, `dashboard` (menu order), `player-detail`, `player-detail-ui`, `env-files`, `e2e/80-players.spec.ts`.
- **Test player:** a staging-approved player has a fake `skipped-` contact and no record (`0073`). Browser checks run locally with a GHL stub on localhost through `GHL_API_BASE`, as `0073` did, with the contact's email matching the account's.
- **Form in tests:** a local run loads production settings, so browser checks set `CV_FORM_URL` to a local stub page. Automated tests never load the real form.

**Docs:** `README.md`, `PLAN_STATUS.md`, portal version bump.

## Risks

- **No signal from GHL:** the admin may miss a submitted form, and a form can't be matched to a player automatically. The frame doesn't help, and a `form_sent` row can mean the form was never filled. The queue keeps `form_sent` rows visible; a webhook can come later.
- **GHL may refuse the frame:** a page can forbid framing with its own `X-Frame-Options` or `frame-ancestors`. This can't be checked from the repo without the real address. Check it on staging, and locally against the real address, before calling the frame done. **Fallback:** the plan's GHL form option as first written: the same setting, opened in a new tab from a button in place of the frame, with the same `form_sent` move. If that is needed, stop and tell the owner, because it differs from their answer.
- **Frame limits on phones and Safari:** third-party cookie blocking can break a multi-step form inside a frame, and a fixed-height frame can be awkward on a phone. The new-tab link covers both. Try the real form at phone width.
- **Real form submits bypass the portal's guards:** the browser posts straight to GHL, so `GHL_READ_ONLY` and the mail guard don't apply. A real submission, even from staging, can change a live contact and start GHL's own notifications and automations. Load the frame in QA, but don't submit it unless the owner names a safe test form or contact.
- **Wrong address:** the only generator address on record is the `0029` admin editor. Players must not get it. `CV_FORM_URL` is the player-facing form, and the owner confirms which page that is.
- **Players table and Profile read GHL:** an approved D1 CV doesn't show there until the link step's write-back, and a player who replaced an old CV still shows the old link there. Next Action and Assets read D1, so they stay right.
- **Link step slips:** `0077` part 1 is unbuilt, so partners can't open a CV until it ships. The owner accepted this in decision 1.
- **Staging refresh:** `pnpm staging:refresh` copies tables and only receipts, so copied `player_cvs` rows point at files staging lacks. The route answers 404; don't extend the refresh in this plan.
- **Personal data in PDFs:** CVs hold personal details. The bucket stays private, and each read checks the session and role.
- **GHL outage:** player routes depend on `resolveOwnContact`. A `GhlError` shows its message and moves nothing.

## Todo

- [x] Answer **To confirm**
- [ ] Get the CV form address per environment and the sample image from the owner, and set `CV_FORM_URL`
- [x] Add the migration and `src/lib/cv.ts` (moves, labels, file check), with tests
- [x] Add `src/server/cv.ts` and `cv-files.ts`, with the signed-in PDF routes
- [x] Build the player choice, own-CV step, upload, failed-check path, CV form frame and "Replace my CV"
- [x] Build `/cv-review`, its detail page, the sidebar item and the PDF upload
- [x] Build the player's approve and revision actions, with email
- [x] Add `cv` to Player Detail and `toPlayerView`, and change Next Action
- [x] Remove the Documents tab and update its tests
- [x] Update the README and `PLAN_STATUS.md`, and bump the portal version
- [x] Run `pnpm run check`
- [ ] Check the real form loads in the frame on staging, without submitting it
- [ ] After `0077` part 1, not on this branch: generate the approved link, and apply decisions 8 and 9

## Acceptance

Written for the decisions below. Each browser check uses a test player whose contact is served by the local GHL stub. Items 1 to 24 are for this branch. Items 25 to 27 belong to the link step and aren't required here.

**Own upload**

1. A player with no CV sees "Add your CV" under Next Action. The Assets tab offers upload my own or create one with us.
2. Choosing upload shows that partners will see their CV, shows the sample image of ours, and offers Continue or switch to the generator.
3. Uploading a real PDF shows "Own CV check" wording, and the admin's CV Review queue lists the player.
4. A renamed image, a PNG, an empty file or a file over 10 MB is refused with a message under the button. The status doesn't change.
5. An admin opens the PDF from CV Review and approves it. The player sees Approved and Open CV, and the PDF opens after signing in. No public link exists.
6. An admin fails a check. Without a note it is refused. With a note the queue shows Check failed, a fake mailer records one email, and the player sees the note. Uploading again returns to Own CV check, and choosing the generator moves to Form sent.

**Generator**

7. Choosing the generator shows the CV form in a frame on the Assets tab, with a link to open it in a new tab, and the queue shows the player as Form sent. A reload shows the form again. Without `CV_FORM_URL` the choice is refused and the status doesn't change. The frame's address carries no contact details, and browser checks use the local stub page.
8. An admin moves the player to For Review, and can paste a CV review link. A link that isn't a web address is refused.
9. An admin uploads a PDF. The player's status becomes "Review your CV", the PDF opens for them, and a fake mailer in the test records one email linking to `APP_URL/player?tab=assets`.
10. The player asks for a revision without a note and is refused. With a note, the admin sees the note in the history, uploads a new PDF, and the player is told again.
11. After at least two revisions the player approves, and the status is Approved. Nothing limits the number of revisions.

**Refused moves and access**

12. Each move out of order answers 409 and changes nothing: approving twice, uploading after approval, or approving from a stale page. Every allowed move appears once in the history.
13. A player can't approve their own `own_check`, and an admin can't approve for a player in `ready_for_player`.
14. Player A can't reach player B's CV. No player route takes a contact ID; `/api/cv-review/<B's id>/file` answers 403 for a player and `/cv-review` redirects to `/forbidden`.
15. A closer and a staff user don't see CV Review in the sidebar and get a refusal at its pages and routes. Signed out, every CV route answers 401.
16. A player whose contact email differs from their account's gets no CV actions.
17. The player's page and its data payload never contain the CV review link, the event actors or an admin's account ID.
18. The bucket has no public CV address: with no session the PDF routes give no file.

**Existing behaviour**

19. Next Action no longer says the CV is missing once a CV is approved, for the player and the admin.
20. A player with a GHL `cvUrl` and no D1 record still sees Open CV and isn't told the CV is missing. "Replace my CV" starts the flow, and the old link stays until the new CV is approved. Highlight video and Transfermarkt rows are unchanged.
21. Player Detail has six tabs and no Documents. `/players/<id>?tab=documents` shows Overview. Social Media still says coming soon. The player still has three tabs.
22. No portal code writes to GHL on this branch. The real form's own submission goes from the browser to GHL, and QA doesn't submit it.
23. `pnpm run check` passes, and `/fxp-verify-behavior` has checked both paths.
24. On staging, the real CV form shows in the frame with no framing error in the browser console, loaded but not submitted. If it is refused, the Risks fallback applies and the owner is told.

**Link step, after `0077` part 1 (not required on this branch)**

25. Approval produces a link on the portal's own address, so a staging link names staging, and it opens the PDF without sign-in. An own CV's link serves the file the player uploaded.
26. A CV that isn't approved gives the same not-found as an unknown address.
27. With `GHL_READ_ONLY` on, nothing is written to GHL. With it off, only `Approved CV Link` changes.

## Decisions

Owner's answers, 6 Nov 2026. All are the recommended option except 2 (free text) and 7.

| # | Question | Decision | Note |
|---|---|---|---|
| 1 | Link order | Ship now, link later | Approval works now. An approved player opens the PDF after signing in. Partners get a link only after `0077` part 1 |
| 2 | Form link | GHL form, you supply. `fits feedback, check` | Owner wrote: "Use cv genearator from ghl inside iframe in portal". This matches no option. Closest is the GHL form from a per-environment setting, because it is a GHL page the owner supplies; the frame replaces opening it. To check: the address, and that it is the player-facing form and not the `0029` admin editor |
| 3 | Failed check | Note, re-upload or generator | Adds `own_failed`. The note is required and the player is emailed |
| 4 | Statuses | Plan's seven, no mapping | With decision 3 the table has eight rows. See **Statuses** |
| 5 | Access | Admins only | Same rule as Players and Approvals |
| 6 | Preview | Sample image | Owner supplies one image showing a made-up player |
| 7 | Old CV links | Show link, offer replace | "Replace my CV" starts the flow, and the old link stays until the new CV is approved |
| 8 | GHL write | Write it | Deferred to the link step. Nothing on this branch writes to GHL |
| 9 | Own CV link | Yes, their file | Deferred to the link step |

## To confirm

None; all answered.

## As built

Built 6 Nov 2026, portal 0.3.19. Updated 7 Nov 2026, portal 0.3.28 (see **Round of 7 Nov 2026**). The migration is `0022_player_cvs.sql`, not applied to production. Apply it before this code goes live, because Player Detail reads `player_cvs`. Nothing on this branch writes to GHL.

**Round of 7 Nov 2026**

- **Main merged:** `origin/main` with plans 0079 and 0080 came in with a merge commit. Their Player Detail, approval and payment pages are kept, with the CV work inside them: the CV card on the Assets tab, no Documents tab, and staff CV data stripped from the player's view. No Next Action change was needed.
- **Migration renamed:** `0020_player_cvs.sql` is now `0022_player_cvs.sql`, same contents. Staging's migration table already records `0022_player_cvs`, and its `0020` and `0021` are plan 0076's. This name works whichever of PR 25 or the 0076 PRs merges first. A local D1 that applied the old name has to be rebuilt, because `player_cvs` already exists in it.
- **Plan 0076 taken out of this PR:** its plan file was a half-revised copy from a worktree collision, and the row in `PLAN_STATUS.md` went with it. The 0076 PRs carry their own. Plans 0077 and 0078 still name `0076` in words, with no file links.
- **Bug 4 (cosmetic):** a chosen PDF's name showed twice in the upload box. `UploadDropzone` gained `singleFileName`, and only `CvDropzone` sets it, so the receipt box and every other box are unchanged. The receipt box still shows a PDF's name twice.

**Only on the staging combined build**

These changes exist only in `origin/staging` commit `8bee574`, because they need plan 0076's code. The 0076 PRs must carry them over:

- **Video card:** an approved CV in `player_cvs` wins over GHL's link, in `playerCvLink` (`src/lib/video.ts`) and `src/app/api/player/video/route.ts`.
- **Admin video board:** the same rule through `cv_approved` in `src/server/videos.ts`. `cv_url` stays a copy of GHL's link, and editors get neither.
- **Player Next Action order:** payment, what the CV needs from the player, a missing video, then "Your CV is with the team", so that line no longer says nothing is needed while footage is.
- **Admin nav and Assets tab:** Players, CV Review, Videos in the nav, and the Assets tab keeps both cards, the admin-only CV row and the finished video fallback.

**Combined staging build with `0076`, portal 0.3.21.** Staging had already applied `0020_player_videos` and `0021_player_video_cv`, so on this build the migration is `0022_player_cvs.sql`, with the same contents. What changed for the two plans to work together:

- **CV on the video card and board.** An approved CV in `player_cvs` wins over GHL's link on the player's video card (`playerCvLink`) and the admin board (`server/videos.ts`, read from D1, no GHL call). Any other status leaves GHL's link. `player_videos.cv_url` stays a copy of GHL's link, and editors get neither.
- **Next Action.** A player's order is payment, what the CV needs from them, a missing video, then "Your CV is with the team". The video has no CV gate (`0076` decision 6), so a CV with the team no longer says nothing is needed while footage is.
- **Nav.** The admin section is Onboard Player, Approvals, Players, CV Review, Videos.
- **Assets tab.** The player sees the CV card, the rows, then the video card. An admin sees the rows, the CV summary, then the video workflow. The CV row stays admin only, and the Highlight video row keeps `0076`'s fallback to a finished video's link.

**Still needed from the owner**

- **`CV_FORM_URL`:** not set in any environment, so "create one with us" is refused with no status change. There is no default. Acceptance 24 (the real form in the frame on staging) can't run until the address is supplied.
- **Sample image:** `apps/portal/public/cv-sample-placeholder.svg` is a marked placeholder showing a made-up player. Replace it with the owner's image and update `CV_SAMPLE_IMAGE` in `src/components/cv-card.tsx`.

**Details the plan left open**

- **`src/server/cv-routes.ts` (new):** the session and role check, multipart read, failure answers and mail settings that the seven CV route handlers share.
- **`player_cv_events`:** no foreign keys, so the first move's event can be written before its row in the same batch. The event's condition is "no row yet" on a first move and "status is still `from`" after that.
- **Latest note:** the newest note of any move. The player's card shows it only in `own_failed` and `revision_requested`.
- **Choosing the generator after a failed check:** clears `file_key` and `file_name`, so the failed upload is no longer served and the admin's PDF step starts empty. The file stays in the bucket.
- **Player's PDF route:** serves whatever `file_key` the row has, so a player can open their own upload during the check, and their last PDF during a revision.
- **Assets tab:** the player's CV is all in the card, with no CV row in the list. The admin keeps the CV row (GHL link, then the PDF route once approved) and gets a status card below it.
- **`/cv-review` reads in its server page:** the plan lists no list route, so paging and search are in the browser. `own_failed` is in the All view, not the default view, because it waits on the player. Acceptance 6's "the queue shows Check failed" is seen there.
- **`CV_MAIL_NOTICE`:** the admin's words for each email result, shown under the button.
- **Sample image format:** SVG, shown with a plain `img`.
- **Refused files (QA fix round):** `UploadDropzone` gained `onReject`, so both CV screens show a refused file's reason under the button, as the only message. A refused file also clears any earlier selection, so Upload can't send a file the player already replaced. Upload with no file keeps that reason.
- **PDF wording (QA fix round):** both screens use `CvDropzone` with "Drag your PDF here, or choose a file". The receipt box and the design system's defaults keep their wording.
- **Local tooling, not named in the plan:** `verify:cv-stub` (GHL stub and stub form) and `verify:cv-seed` (local accounts). See the README.

**Not done on this branch**

- The link step and decisions 8 and 9, as planned.
- `/fxp-verify-behavior` and the staging check (acceptance 23's browser part and 24): QA's steps. The flow was only smoke-tested with HTTP requests against the local stubs.

## Retro

Bug numbers restart in rounds 3 and 4, so bug 1 of one round isn't bug 1 of another. Rounds 1 and 2 had no Retro written at the time and were added in round 3, from their QA reports.

**Round 1 (QA comment 6664685124, head `25dc09a`)**

| Bug | Severity | Root cause | Why missed | State |
|---|---|---|---|---|
| 1. Refused file's reason above the button, and the message under it generic or stale | Minor | `UploadDropzone` showed a refusal in its own message and told the screen nothing, so the CV screens couldn't clear the selection or replace their earlier message | Tests: acceptance 4 says "under the button", but `tests/cv.test.ts` covered only `checkCvFile`'s answers, not where the message shows | Fixed in `b85bc21` |
| 2. PDF box says "Drag your image here" | Cosmetic | Neither CV screen passed `prompt`, so the design system's default showed | Code: the default wording was left in place. Tests: no check of the box's wording | Fixed in `b85bc21` |
| 3. `pnpm run check` fails with `tsx: command not found` | Major (tooling) | The design system ran `tsx` without declaring it. Not caused by this PR | Why it passed for the builder wasn't established | Fixed on main in `32ed81b` (Declare tsx in the design system) |

**Round 2 (QA comment 6671196314, head `b85bc21`)**

| Bug | Severity | Root cause | Why missed | State |
|---|---|---|---|---|
| 4. A chosen PDF's name shows twice | Cosmetic | For a non-image file, the upload box shows the name where an image's preview goes and again in its details | Tests: the round 1 fix's test rendered the box with no file chosen | Fixed in `dbec67f`. The receipt box keeps it on purpose |

**Round 3 (QA comment 6691021235, head `7138305`): PASS 22, FAIL 0, partly tested 1, not tested 1**

| Bug | Severity | Root cause | Why missed | State |
|---|---|---|---|---|
| 1. Refused file's reason below the fold on the admin's CV Review page (top at 923 px in a 900 px window) | Minor | The round 1 fix made the alert under the button the only message. On `cv-review-detail.tsx` that alert closes the Next step card, below the CV card and the box, and nothing scrolls to it. The refusal also leaves the box looking unchanged | Plan: acceptance 4 asks for position, not that the message is in view. Tests: `tests/cv.test.ts` checks source order only. Round 2 QA checked the admin alert's order, not the window. The player's card is shorter, so it didn't show there | Open, for the human |
| 2. Player's revise route gives a raw validation message when `note` is missing | Cosmetic | `decideCv` (`src/server/cv.ts`, line 113) returns the schema's message for a note error. The custom messages in `src/lib/cv.ts` are on `min` and `max`, so a missing note fails the type check first and gets the library's default. The admin path uses fixed wording | Plan: acceptance 10 says "refused" with no wording. Tests: `tests/player-cv-api.test.ts` checks status 400 only. The page disables Send without a note, so no browser walk reaches it | Open, for the human |

Fix list: no fixes needed. Neither bug loses data or blocks a task: the status doesn't change on a refused file, and bug 2 needs a hand-made request.

Seen in round 3, not bugs of this plan:

- **Sign-in form can put the password in a URL** (later reproduced and fixed on its own branch, `fix/auth-form-password-in-url`, portal 0.3.32). `login-form.tsx` renders `AuthForm` with no `method`, so a submit before hydration is a browser GET to `/login` with the email and password in the query. From reading the code only, not reproduced: QA waited for hydration. This branch doesn't change the form, which dates from 21 Oct 2026. It's a security question outside this plan, so it goes to the human. `change-password-form.tsx` also uses `AuthForm` and wasn't checked.
- **`dashboard_player_counts_failed`:** logged once on the admin Dashboard. The cause is unverified. This branch doesn't change `src/app/(app)/page.tsx`.
- **`SQLITE_BUSY` 500s:** two, when QA restarted the dev server with tabs open. Read as a test-run effect, not repeated, and not separately proven.

**Round 4 (QA comment 6691458218, combined staging build `1475ab7`: PR 25 head `1a108f7` merged with unmerged plan 0076): 4 browser checks passed, one with bug 1. Staging run: 39 passed, 6 failed, 42 skipped, the same 6 as the earlier run**

| Bug | Severity | Root cause | Why missed | State |
|---|---|---|---|---|
| 1. Player's video card still says "No CV on file yet" after the player approves their CV, until a reload. With footage already sent, the Open CV line is missing instead | Minor | `PlayerVideoCard` fetches `/api/player/video` once when it mounts (`useBoard`, `video-boards.tsx`). `CvCard`'s `onChanged` is `router.refresh()` (`player-detail.tsx`, line 178), which renews server data and keeps a mounted client component, so nothing asks the card to fetch again. The route's answer is right, and the stored data and admin board are unaffected | Code: fetching once was safe in plan 0076, where the link came only from GHL and nothing on this page could change it. The combined merge `8bee574` made the route read `player_cvs`, so the CV card can now change the answer, and refresh wasn't part of that carry-over. Plan: neither plan names this page-level case, and **Only on the staging combined build** lists the link rule but not refresh. Tests: `player-video-api.test.ts` checks the route, and the card's markup tests render with no effects, so nothing covers the two cards together. It can't occur on either PR alone | Open, for the human. Not on PR 25. The fix belongs on 0076 PR B (PR 26) with the carry-over |

Fix list: no fixes needed for this plan. Bug 1 loses no data and blocks no task: the player can still send footage, and a reload corrects the card.

Seen in round 4, not bugs of this plan:

- **Carry-over not on PR 26 yet:** at `edb1f95`, `playerCvLink` still takes the player only and PR 26 doesn't contain PR 25. As it stands, a player with only a portal-approved CV would see no CV on the video card, even after a reload (from reading the code).
- **Next Action after sending footage:** the video card's `onChanged` only reloads the card, so "Highlight video missing" should stay on Overview until a reload. It's in PR 26's code too. From reading the code only, not reproduced.
- **Coverage:** `76-video-boards` is still `fixme` and no spec covers the CV flow, so the staging run gave neither any coverage.
- **PWTest rows:** 11 left on staging. `scripts/e2e-cleanup.ts` line 20 is hard-coded to `--env production`, so it can't clean them. Nothing was cleaned up.
