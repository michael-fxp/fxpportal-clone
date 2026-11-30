# Plan: Video Highlights workflow in the portal

Status: PR A (staff side) and PR B (player side) built, merged with main 7 Nov 2026 (portal 0.3.29 and 0.3.30), neither merged to main and not in production. Staging ran PR B at `edb1f95` before this merge. PR C and phase 2 come later. Written 5 Nov 2026, revised 6 Nov 2026.

Later change: plan 0091 (`0091_player_cv_tab_video_board.md`, portal 0.3.75) moved PR B's player card to a Video Highlights tab on the player's Home: a read-only board whose card opens a modal with the same forms (`components/player-video-board.tsx`; `player-video-card.tsx` is gone).

Source: Confluence [2 - Video Highlights](https://chpecson.atlassian.net/wiki/spaces/SD/pages/5767169/2+-+Video+Highlights).

A player sends footage, an admin checks it, an editor makes the video and the player approves it or asks for revisions. Player, admin and editor boards follow the same video.

Replaces `0029` section 8 where they differ. Branch `feat/0076-video_highlights_workflow`. Size large: four PRs, with GHL writes and email isolated in one of them.

## Current state

Checked against this branch, 6 Nov 2026. Paths are under `apps/portal` unless they say otherwise.

- **No video workflow.** The portal only shows a video link from GHL: `videoUrl` in `src/lib/players.ts:19`. The Players table and the next-action text (`src/lib/player-detail.ts:141,166`) read it, so they say the video is missing until that field is set.
- **Old code is gone.** `apps/legacy-admin` was removed in `13cdb95`. It used GHL `vh_*` tags, which `0030` says trigger delivery messages.
- **Status storage is decided:** D1 (`0030`).
- **Statuses differ from Base.** `0030` lines 27 and 42 count 10 video statuses, listed in `git show 13cdb95^:apps/legacy-admin/docs/PLAYER-CV-VIDEO-WORKFLOW.md` lines 24-35: Ready for Editor, In Progress, Admin Review, Delivery Ready, Player Review, Revision Requested, Revision Admin Review, Admin Changes Required, Revision Delivery Ready, Complete. The Confluence flow adds intake before editing and has no admin check of the finished video. Base itself (a Google Doc) was not read.
- **No editor role.** Roles are admin, staff, closer and player (`src/lib/hubs.ts:2`). A `highlight_editors` hub exists (`src/lib/hubs.ts:16`) and `0029` section 8 uses it.
- **Hubs protect nothing.** They only filter the sidebar and Workspaces. New staff default to every hub (`README.md:5`, `src/components/invite-form.tsx:14`), and the portal does not gate hub routes.
- **A board exists, unused by the portal.** `KanbanBoard` is at `apps/shared/design-system/src/components/kanban.tsx:92`, exported from `components/index.ts:49`, with a story in `src/stories/boards.stories.tsx`. Cards have no link or action slot, move buttons only go to the neighbouring column, and the empty text says "Move a task in to start". Leaving out `onMove` already turns off dragging and the move buttons.
- **The player's contact has a safe source.** `resolveOwnContact` (`src/server/own-contact.ts`) takes it from the session, never the URL. `OWN_ACCOUNT` in `tests/player-access.test.ts:31` lists the routes players may call.
- **CV.** `0075` is unbuilt. `cvUrl` (`src/lib/players.ts:18`) reads GHL, and its first alias is Approved CV Link.
- **No messaging.** Messages is coming soon in the sidebar, and Send Message is disabled on Player Detail.
- **No scheduled jobs.** `wrangler.jsonc:4` `main` points at the generated `.open-next/worker.js`, with no custom entry. `apps/portal-search-engine` has hourly crons and `crons: []` on staging. `envValue` (`src/server/runtime-env.ts:24`) needs `getCloudflareContext`.
- **Mail guard.** `resendMailer` (`src/server/approval-notice.ts`) refuses other recipients outside production with `MailRefusedError`; only `delivered@resend.dev` and `delivered+label@resend.dev` pass.
- **No large uploads.** The current upload limit is 10 MB for receipts (`src/lib/receipt.ts:8`). The private `PORTAL_FILES` bucket exists.
- **Next migration is `0020`.** `0015`-`0017` are a gap; do not fill it. `0075` also wants `0020` and the Assets tab, so whichever builds second rebases.

## Scope

**In, by PR.** A and B touch neither GHL writes nor mail. This run builds A and B (decision 1). PR C and phase 2 are not in this run, and questions 8-11 in **To confirm** must be answered before them.

**PR A: staff side**

- Migration `0020`, the status rules in `src/lib/video.ts`, staff routes.
- `KanbanBoard` extension, admin board, editor board.
- Admin review and missing-files note, assignment with a 24-48 hour timeline, editor's final video link, on-screen label shown to the editor.
- Read-only status and final link on the Assets tab for staff.

**PR B: player side**

- Submission: links to 2-3 photos and to video clips (decision 4), clip note (jersey color and number, or timestamps with titles), and an on-screen label such as "Header goal". The CV link shows if there is one, and is not required (decision 6).
- Player card on the Assets tab: status, missing-files note, final video link.
- Approve or request a revision, limit of 3. After the third, the player can only approve or contact an admin outside the portal (decision 7).

**PR C: side effects**

- Scheduler and the daily 3-day job: not approved, CapCut link saved, reminders sent, board flag.
- All email: missing files, video ready, assignment, reminders.
- Any GHL writes (To confirm 8).

**Phase 2: raw uploads to R2, its own PR**

- Direct uploads from the player's browser to R2.
- Raw footage deleted after approval, as costed in `0078`.

**Each PR:** tests, README, `PLAN_STATUS.md`, portal version bump.

**Out**

- Editor payout calculation. The 1-month copy only keeps the reference.
- A general messaging feature.
- Importing existing `vh_*` state.
- Player's YouTube upload and link (`0077`).
- `0075` itself.

## Decisions already made

Answered by the owner on 5 Nov 2026 while writing the Confluence page.

| Question | Answer |
|---|---|
| Card order | Approved goes from 6 to 9; revised goes from 8 back to 6 |
| No reply in 3 days | Not approved; reminders continue, with the CapCut file saved for later revisions |
| Carla | Assigned editor, but the page only says "editor" |
| Missing list items | Nothing is missing |

The Admin board, its column names (Missing Files, Review, Reminders, Records) and the steps numbered with letters were drafted for Confluence, not taken from the original notes. The owner published them, but they're worth a look during review.

## Approach

Written for the answers in **Decisions**. The PR C and phase 2 parts assume the recommended answers to questions 8-11, which are still open; a different answer changes the part it names.

**Defaults, no decision needed**

- The 3-day clock restarts each time a video reaches `player_review`.
- Staging has `crons: []`, like the search engine. QA runs the job through the protected route, with an admin session, outside production only.
- Mail goes from the existing `RESEND_MAIL_FROM`. If it is unset, nothing is sent and an event is logged, as approvals do.
- Reminders stop when the player approves.
- One open video per player, enforced by a partial unique index.
- A new video needs a linked contact (`resolveOwnContact` answers `ready`); other states show the existing "being set up" kind of message.

**Data: `migrations/0020_player_videos.sql`**

- `player_videos`: GHL contact ID, player name snapshot, `status`, assigned editor, on-screen label, clip note, missing-files note, revision count, `review_sent_at`, `last_reminder_at`, `approved_at`.
- `player_video_files`: video ID, kind (`photo`, `clip`, `final`, `capcut`), required `url`. No R2 key in phase 1 (decision 4); phase 2 adds it in its own migration.
- `player_video_events`: who, when, from and to status, note.
- The name snapshot means boards make no GHL call per card.

**Statuses, numbered as on the Confluence page**

| Step | Board | Status | Base status |
|---|---|---|---|
| 1 | Player | `uploaded` | none |
| 2, 2a | Player, Admin | `admin_review` | none |
| 2b | Admin | `files_missing`, back to `uploaded` | none |
| 3, 4 | Player, Editor | `ready_for_editing` (the player sees Editing) | Ready for Editor |
| 5 | Editor | `editing` | In Progress |
| 5a | Admin | `final_review`, passes to 6 or returns to the editor with a note (decision 2) | Admin Review, Revision Admin Review, Admin Changes Required |
| 6 | Editor | `player_review` | Player Review |
| 7, 8 | Player, Editor | `revision`, then `final_review`, then back to `player_review` | Revision Requested |
| 9, 10 | Editor, Player | `done` | Complete |

- Base's Delivery Ready and Revision Delivery Ready only existed to fire GHL messages, so they have no status here.
- Step 5a keeps the owner's order: approved still goes from 6 to 9, and revised still returns to 6. It adds one stop before 6. Both first and revised videos stop there (decision 2), so neither `editing` nor `revision` goes straight to `player_review`.
- `src/lib/video.ts`: a pure `nextStatus(video, action, actor)` holds every move and the limit of 3. `playerCvLink(player)` is the one small helper that reads `cvUrl`, so `player_cvs` from `0075` can replace it later.
- Each write is one D1 batch: `UPDATE ... WHERE id = ? AND status = ?` plus the event row. A loser answers 409, so double clicks and races cannot pass the limit.

**Routes**

| Route | Who |
|---|---|
| `GET /api/videos`, `POST /api/videos/[id]/review`, `/assign`, `/check` | Admin |
| `GET /api/videos/editing`, `POST /api/videos/[id]/start`, `/final` | Editor, only when assigned; admin |
| `GET`, `POST /api/player/video`, `POST /api/player/video/decision` | Player, own contact only |
| `POST /api/internal/video-job` (PR C, not this run) | `VIDEO_JOB_SECRET`, or an admin session outside production |

- Writes use `requireSameOrigin`. Submission uses `withinRateLimit`. Links must pass `safeUrl`.
- Add `/^player\/video/` to `OWN_ACCOUNT`, so the existing test still proves players are refused everywhere else.

**Boards**

- **Reuse `KanbanBoard`, no new board.** Add optional `href` and `actions` slots to `TaskCardData` and an `emptyText` to the board, with a story in `boards.stories.tsx`.
- Portal boards leave out `onMove`: no dragging, because each move has a form or a server check. Action buttons sit on the card, and notices go under the button that triggered them.
- **Player:** a video card on the Assets tab of `/player` (`src/components/player-detail.tsx:110`).
- **Admin:** `/video`, all videos, using the Confluence columns plus a Final Check column for `final_review` (decision 2). The reminder flag arrives with PR C.
- **Editor:** `/video/editing`, only that editor's videos, with the player's name and links to the raw assets. No email, phone or payment data.
- `src/lib/nav.ts`: Videos (admin only), Editing (`highlight_editors` hub). New icons go through the map in `icons.tsx` and `<Icon />`.

**Editor access**

- Staff account with the `highlight_editors` hub.
- That hub stops being a default: `invite-form.tsx` leaves it out, and `0020` removes it from current staff. It has no page yet, so nobody loses anything.
- The real protection is on the server: the page and routes check the hub, and every query filters by assignment. A hub alone shows an empty board.
- Only staff with the hub appear in the assign list. The users table's "All hubs" chip needs a look, because it compares against the full staff hub count.

**Files in phase 1**

Everything is a link (decision 4). Photos, clips, final video and CapCut are `player_video_files` rows with a `url`, and each must pass `safeUrl`. The CV link comes from `playerCvLink`. Nothing is stored, nothing goes to `PORTAL_FILES` and there is no new file route. A stored file would need an authenticated route, as receipts have, so that waits for phase 2.

**Missing files message (2b)**

Messaging doesn't exist yet, so store the admin's note on the video and show it on the player's card (PR A stores, PR B shows). PR C adds the email.

**3-day rule (6a, 6b), PR C**

- Likely design: a small wrapper as `main` re-exports `fetch` from `.open-next/worker.js` and adds `scheduled`, which calls the protected route through the Worker's own `fetch`, because `envValue` needs `getCloudflareContext`. **Unconfirmed; confirm at build.**
- Fallback: a separate cron Worker with a service binding, like `apps/portal-search-engine`.
- The job finds `player_review` videos past 3 days with no reminder in the last 3 days, sends the mail, sets the board flag and asks the editor for the CapCut link. The video stays unapproved.
- It catches `MailRefusedError` per recipient and does not record that reminder as sent.

**GHL, PR C only**

On `done`, write the final link to the video field so the Players table and next action are right. No `vh_*` tags. This needs a new field writer in `src/server/ghl.ts`, next to `setProgramStatus`.

**Raw uploads (phase 2)**

- Keep raw uploads out of the portal Worker. Workers have a request size limit (100 MB on most Cloudflare plans; confirm at build time).
- Use signed multipart uploads directly to R2, with R2 credentials as a secret and CORS on the bucket.
- Put raw files under `video-raw/` so a lifecycle rule can target only them.
- Delete raw files at approval, with a lifecycle rule as a safety net. See `0078`.
- Raw footage may include minors. Keep the bucket private, serve files through an authenticated route, and use short-lived links.

**Retention (phase 2)**

The Confluence page says to keep the video for 1 month for the editor's payout, and the cost page says to delete videos after approval. This plan reads those as two rules: raw footage goes at approval, and the editor's final video and CapCut file stay for 30 days. See To confirm 11.

**Tests and docs**

- `tests/video.test.ts`: every move, every refused move, the limit of 3.
- Route tests: who may call each route, assignment filter, own contact only.
- PR A and B: tests assert that `fetch` never sees a GHL write or a Resend call.
- PR C: fake mailer and fake `fetch`, as the approvals tests do; `MailRefusedError` leaves `last_reminder_at` unset.
- README: a section per PR. Local QA for PR A needs a seeded video, so document the local command.

## As built

PR A, 6 Nov 2026, portal 0.3.19. PR B, 6 Nov 2026, portal 0.3.20, stacked on PR A. Merged with main 7 Nov 2026: PR A portal 0.3.29, PR B portal 0.3.30. PR C and phase 2 are not built.

### Changed by plan 0089, 11 Nov 2026 (portal 0.3.61)

The board cards no longer hold facts, links or forms. A card shows the player, status, editor, due date and revision count, and opens a two-pane modal (`src/components/video-card-modal.tsx`) that holds everything the card held, with the same forms, words and requests, plus an activity history from `player_video_events` (`GET /api/videos/<id>/activity`). Statuses, moves, `ADMIN_DROPS`, `EDITOR_DROPS` and the existing routes are unchanged. Where this plan says "card" for the staff boards, read "card modal". See `0089_video_board_trello_card_modal.md`.

### Merged with main, 7 Nov 2026

Main brought plans 0075, 0079 and 0080. The tag `v0.3.29-staging` already exists (`ad77abc`, main plus this plan), so a staging release of PR A alone at 0.3.29 would need another number. PR B's 0.3.30 is free.

- **Migrations:** `0020` and `0021` keep their numbers, and `0075` is `0022_player_cvs`. No table is shared. `cv_url` stays a copy of GHL's link, and an approved CV is read from `player_cvs`. Apply all three before this code goes live, because Player Detail reads `player_videos` and `player_cvs`, and the admin board reads both.
- **Carried over from the staging combined build,** as plan 0075's **As built** asks: an approved CV in `player_cvs` wins on the player's card (`playerCvLink`) and the admin board (`cv_approved`); editors get neither. A player's Next Action is payment, what the CV needs, a missing video, then "Your CV is with the team", because the video has no CV gate (decision 6). Admin nav is Players, CV Review, Videos. The Assets tab keeps both cards, the admin-only CV row and the finished video fallback.
- **Still open:** plan 0075's Retro round 4, bug 1: the video card still says "No CV on file yet" after the player approves their CV, until a reload. It is not changed here, and neither is the Next Action that stays until a reload after sending footage.

### PR B: player side

**Fixes from QA, 6 Nov 2026, still portal 0.3.20** (nothing was released with that version)

- **Bug 1, criterion 2.** The admin card has an "Editor:" line with the name. The avatar stays as it was, and so do `KanbanBoard` and `AvatarGroup`.
- **Bug 2, criterion 19.** The Highlight video row on Assets shows GHL's link, else the final link of a video in `done`, read from D1 (`doneVideoLink`), else Not recorded. No GHL write. The row is shared, so staff Player Detail shows the same. Earlier statuses never reach the row, so a player cannot open an unchecked link (decision 2). The card's state does not use this link: decision 5 still looks at GHL's link alone.
- **Bug 3, criterion 1.** A Missing Files card shows the note once, under "Missing:". The move's note hides only when "Missing:" has text, so a card with nothing there still shows it.
- **Bug 4, criterion 21.** With no requests left the lead line reads "Watch your video, then approve it."
- **Bug 5, criterion 12.** The Kanban story's check names its own note (`Move log`). The query was there before PR A: the board's live region is on `main` too. Only the story changed.

**For owner review**

- **A finished video blocks a new submission.** Acceptance 18 only rules out a second open video, and the index allows one after `done`. The card shows `done` with no form and the route answers 409, so a second video stays a decision for the owner.
- **Clip note and on-screen label are optional.** Acceptance 15 lists what refuses, and these are not on it. The admin's review catches a gap. Requiring them is a small change.
- **Approve has no confirm step and no undo.** The plan asks for neither.
- **After the third request, the contact is `SUPPORT_CONTACT`.** It is the support text the Welcome email already uses. Without it, the card uses Home's "details in your Welcome guide".

**Choices the plan left open**

- **`uploaded` never rests.** Acceptance 14 and 16 need the video in Review after one press, and admins have no button at `uploaded`. So a submission logs `uploaded` then `admin_review` and stores `admin_review`; a correction logs `files_missing`, `uploaded`, `admin_review`. `nextStatus` still decides each step. A seeded `uploaded` video can be sent on from the form.
- **Migration `0021` adds `player_videos.cv_url`,** a copy of the CV link when the player submits or corrects, because boards make no GHL call per card and decision 6 needs "No CV" there. A CV added later still reads "No CV" until a correction. The player's card reads the live link.
- **The editor card has no CV link.** A CV carries the contact details that acceptance 8 keeps from editors.
- **An open video beats a GHL video link.** Decision 5 speaks of players with no video in the workflow. If GHL gets a link while a video is open, hiding the video would strand it.
- **Player's status words.** Editing covers `ready_for_editing` (as the plan says), `editing` and `final_review`. The rest are `PLAYER_VIDEO_LABEL`.
- **The final link is hidden until Player Review.** Otherwise a player could open a link the admin has not checked (decision 2), or the old one during a revision.
- **A correction replaces all photos and clips** and clears the note; the event log keeps the note.
- **At most 10 clips,** 120 characters for the label, 30 submissions an hour per player.
- **A bad body answers 400.** A strict schema refuses any field naming a video or contact, even from the owner of that video.
- **Next Action changed for players.** It told them to send a missing video to the team, which contradicted the new form. It now points to the Assets tab, and a video in the workflow no longer counts as missing. It does not yet prompt for a review or missing files.
- **Local QA helpers added:** `video:player` (throwaway account, `.test` addresses only) and `video:stub` (GHL reads on the loopback, every write refused). `video:seed` gained `--contact` and `--revisions`.

**Known limits**

- **The Players table and the staff Next Action still read GHL,** so a finished video reads as missing there until PR C writes the link. The player's Next Action already treats it as not missing.
- **A returned revision hides the player's note on the card.** The board's note is the latest move's, so when an admin returns a revised video the editor sees the admin's note. The player's note stays in the event log. It comes from PR A's query and is not changed.
- **`e2e/76-video-boards.spec.ts` covers only the refusals of the player route,** and is still skipped: the suite has no player account and targets a deployed portal.
- **Migration clash, settled:** `0075` merged first as `0022_player_cvs`, so `0021` keeps its number.

### PR A: staff side

**For owner review**

- **Admin board columns.** The plan names Missing Files, Review, Reminders, Records and Final Check, and the board shows all videos. `ready_for_editing`, `editing`, `revision` and `player_review` have no named column, so they sit in read-only columns called Ready for Editing, Editing, Revision and Player Review. `uploaded` shares Review, read only.
- **Reminders column left out.** It has no data until PR C. `last_reminder_at` is in migration `0020` and stays empty.

**Choices the plan left open**

- **A review passes by assigning.** `/assign` moves `admin_review` to `ready_for_editing`; `/review` only marks files missing.
- **A returned video goes back to where the editor was:** `editing` for a first video, `revision` for a revised one. A return uses up no revision.
- **`assigned_at` column added**, so the card can show the 24-48 hour timeline. It is a fixed window from the assignment, shown as dates in the business time zone. Nothing enforces it.
- **No reassignment.** Cards past Review are read only, as decided for those columns. If an editor leaves, an admin can do the editor's steps from `/video/editing`, which shows admins every assigned video.
- **`/final` also saves a CapCut link alone,** with no move, during `editing`, `revision`, `final_review` and `player_review`, because PR C asks for that link during Player Review.
- **Default hubs changed on the server too.** `validateHubs` no longer defaults to Highlight Editors, so an API invite or a demoted admin does not get it either.
- **Highlight Editors tile on `/workspaces`** now opens `/video/editing`.
- **Grab cursor.** `.ds-task` always showed a grab cursor and blocked text selection; it now applies to draggable cards only.

**Known limits**

- **`player_review`, `uploaded` and `files_missing` could not move in PR A:** their moves are the player's, and PR B added the routes.
- **"All hubs" chip left as it is.** It still compares against the full staff hub count, so it only shows for someone who really holds all four, Highlight Editors included. Current staff now show their hubs as chips.
- **Staff whose only hub was Highlight Editors** have no hubs after `0020`. An admin editing such an account without sending a hub list gives them the default hubs, because of the existing rule in `user-admin.ts`. Not changed.
- **Seeded cards link to Player Detail with a fake contact,** which answers not found.
- **`e2e/76-video-boards.spec.ts` has not run:** the suite targets a deployed portal, so it is marked fixme until `E2E_VIDEO_BOARDS=1`.
- **Migration clash, settled:** `0075` merged first and moved to `0022_player_cvs`, so this plan keeps `0020`. Its tables and this plan's share no names.

**Plan assumptions checked**

- `KanbanBoard`: right. Leaving out `onMove` turns off dragging and move buttons. The only surprise was the grab cursor above.
- OpenNext scheduled handler: not touched, still unconfirmed. It belongs to PR C.

## Risks

- **`vh_*` tags message real players.** `updateTags` (`src/server/ghl.ts:184`) adding `vh_ready_delivery` or `vh_revision_delivery_ready` fires GHL delivery messages in production. Mitigation: no tags recommended; any GHL write stays in PR C.
- **Local runs can reach production GHL.** `GHL_READ_ONLY` skips writes on staging only, and local runs can load production settings. Mitigation: local tests of PR C use the `GHL_API_BASE` stub (`README.md:93`).
- **Reminders have no human trigger.** `staging:refresh` copies production data, so a staging run would see real players. Mitigation: staging cron off, `mailAllowed` refuses, and the job catches `MailRefusedError` per recipient without recording it as sent. Stop for the human before any real mail.
- **Scheduled handler may not fit OpenNext.** Mitigation: confirm first in PR C; the separate Worker is the fallback.
- **Workers Free CPU limit.** `0078` says the 10 ms limit causes 1102 errors, and a job sending many emails is worse. Mitigation: small batches, and do PR C after Workers Paid.
- **Footage of minors.** With links, a player's footage sits wherever they shared it, possibly public. Mitigation: show the links to the assigned editor and admins only; phase 2 moves footage to the private bucket behind an authenticated route.
- **Staff could see other players' footage.** Hubs restrict nothing and default to everyone. Mitigation: server check plus assignment filter, with a negative test.
- **A and B alone notify nobody.** Nobody learns a video is ready, and `done` videos still read as missing in the Players table. Mitigation: Assets shows the D1 link; do not release A and B to production as the final state without C or a manual process.
- **In-flight players.** No `vh_*` import, so someone mid-edit could see the submit form. Mitigation: a GHL video link shows as complete (decision 5); someone mid-edit with no link still sees the form, so the admin tells them directly.
- **Stale name snapshot.** A renamed player keeps the old name on boards. Acceptable; Player Detail stays live.
- **Lifecycle rule could delete open footage.** In phase 2, set it longer than any open video can reasonably run, and check it against `0078`.
- **Clash with `0075`:** migration number and the Assets tab. Whichever builds second rebases.

## Todo

Before building

- [x] Answer questions 1-7
- [ ] Answer questions 8-10 before PR C
- [ ] Answer question 11 before phase 2

PR A: staff side

- [x] Migration `0020`, including the hub change
- [x] `src/lib/video.ts` with tests
- [x] `KanbanBoard` slots and `emptyText`, with the story
- [x] Staff routes and access tests
- [x] Admin board at `/video`: review, missing-files note, assign, final check
- [x] Editor board at `/video/editing`: start, final video link, CapCut link
- [x] Read-only status on the Assets tab, nav items, local seed command
- [x] README, `PLAN_STATUS.md`, version bump

PR B: player side

- [x] `/api/player/video` routes, `OWN_ACCOUNT`, tests
- [x] Submission form and player card on the Assets tab
- [x] Approve and revise, limit of 3 on the server, then approve or contact admin (decision 7)
- [x] In-flight rule: a GHL video link means complete (decision 5). `playerCvLink`, no gate, "No CV" on the admin card (decision 6)
- [x] README, `PLAN_STATUS.md`, version bump

PR C: side effects. Not this run. Stop for the human before any GHL write or real mail.

- [ ] Confirm the scheduled handler, or use the separate Worker
- [ ] Protected route, 3-day job, board flag, CapCut request
- [ ] Emails, with guardian rule (To confirm 10)
- [ ] Final link written to GHL (To confirm 8)
- [ ] README, `PLAN_STATUS.md`, version bump

Phase 2: not this run

- [ ] Confirm the upload size limit and choose the signed-upload method
- [ ] Add the bucket CORS, credentials, upload screen and authenticated read route
- [ ] Add deletion at approval and the lifecycle rule (`0078`)
- [ ] Test with a real large file on staging

## Acceptance

PR A and PR B are written for the answers in **Decisions**. PR C and phase 2 assume the recommended answers to questions 8-11 and change if those differ. Each names its PR.

**PR A**

1. With a seeded video, an admin at `/video` sees it in Review. Marking files missing needs a note, and the card moves to Missing Files.
2. An admin assigns a video to an editor, and the card shows the editor and the 24-48 hour timeline.
3. The assign list shows only staff with the Highlight Editors hub.
4. An editor at `/video/editing` sees only videos assigned to them. Calling `GET /api/videos` or opening another video's route as that editor is refused.
5. Staff without the hub get a refusal at `/video/editing`, even by typing the address. Staff with the hub and no assignment see an empty board.
6. A newly invited staff member has the Highlight Editors hub unticked, and current staff no longer have it.
7. A player or closer opening `/video` or `/video/editing`, or calling the staff routes, is refused.
8. The editor sees the player's name and assets, and no email, phone or payment data.
9. The editor adds a final video link; text that is not an http or https link is refused, with the notice under the button.
10. An admin passes the final check and the video reaches Player Review, or returns it with a note and it goes back to the editor. Editors cannot pass their own check.
11. A wrong move, such as passing a video still in Review, answers an error and changes nothing.
12. Board cards have no drag, and the empty columns do not say "Move a task in". The Storybook board story shows the new slots, and the old story still works.
13. A test proves no GHL write and no Resend call happened in a full staff run.

**PR B**

14. A player opens Assets on Home, fills in the submission, and it appears on the admin board in Review.
15. Submitting with fewer than 2 photo links, more than 3, no clip link, or text that is not an http or https link refuses, naming the field. Typed answers stay.
16. The player with files missing sees the admin's note on their card, can correct it, and returns to Review.
17. A player sees only their own video. A changed ID, URL or body cannot reach another player's video: the contact comes from the session.
18. A player cannot submit a second open video.
19. The player approves and the card shows done with the final link, and the video moves to the done column on the staff boards.
20. The player requests a revision with a note, up to 3 times. The card shows how many are left.
21. A fourth request sent straight to the route is refused on the server and changes nothing. The card offers approve and how to contact an admin.
22. A player with `videoUrl` already set sees that video as complete, not the submit form.
23. A player with no CV link can still submit, and the admin sees "No CV" on the card.
24. A test proves no GHL write and no Resend call happened in a full player run.

**PR C**

25. A video past 3 days gets one reminder, shows the board flag, asks the editor for the CapCut link and stays unapproved.
26. Running the job again the same day sends nothing. A fourth day sends nothing. Day 6 sends the next.
27. A new revised video restarts the clock.
28. Approving stops the reminders.
29. On staging, a run with real player addresses sends nothing, logs the refusal, and leaves the reminder unrecorded. Only `delivered@resend.dev` addresses receive mail, with the `[staging]` subject.
30. The job route refuses a call with no secret and no admin session. In production an admin session alone is refused.
31. A player aged 16 or under gets the mail along with their guardian; an older player gets it alone.
32. On `done`, the final link reaches the GHL field in the stub, and no `vh_*` tag is sent. Staging makes no write (`GHL_READ_ONLY`).
33. The Players table and next action stop saying the video is missing once that field is set.

**Phase 2**

34. A large file goes straight to R2 from the browser, and the portal Worker never receives its bytes.
35. Opening a raw file with no session, or as the wrong editor or player, is refused.
36. After approval, the raw files are gone from R2 and the final video remains. After 30 days the final video and CapCut file are gone.

**Every PR**

37. `pnpm run check` passes, and `/fxp-qa` has checked the boards in that PR.

## Decisions

Answered by the owner at gate 1, 6 Nov 2026.

| # | Question | Decision | Note |
|---|---|---|---|
| 1 | Which PRs should this run build? | A and B | Full workflow on boards, no GHL write and no mail. Not the final production state. |
| 2 | Should an admin check the finished video before the player sees it? | Check every video | First and revised videos; `final_review` on the admin board. |
| 3 | How do editors get access? | Highlight Editors, opt-in | Staff account; the hub stops being a default and is removed from current staff. |
| 4 | In phase 1, which items are links and which are stored files? | All links | Photos, clips, CV, final video and CapCut are links until phase 2. A `url` field, no R2 key. |
| 5 | What do players already mid-way in the old `vh_*` process see? | Video link means complete | With a GHL video link they see it as complete; others see the submit form. |
| 6 | Must the player have an approved CV before submitting? | No gate | Show the CV link if there is one; the admin sees "No CV" and can mark files missing. |
| 7 | What happens after the third revision request? | Approve or contact admin | The player can only approve, or contact an admin outside the portal. |
| 8 | What should the portal write to GHL? | Deferred, still open | Ask before PR C. |
| 9 | Who gets told what, and how often? | Deferred, still open | Ask before PR C. |
| 10 | Who gets mail about a minor's video? | Deferred, still open | Ask before PR C. |
| 11 | How long are stored files kept? | Deferred, still open | Ask before phase 2. |

## To confirm

None for this run; questions 8-11 stay open for PR C and phase 2

8. **What should the portal write to GHL?** `vh_ready_delivery` and `vh_revision_delivery_ready` send delivery messages. The Players table and next action read the GHL video link. Only PR C.
   - **Final link, no tags (Recommended).** Table and next action stay right; portal mail replaces delivery messages.
   - **Final link and delivery tags.** GHL keeps messaging players; the portal sends no ready mail.
   - **Final link and all tags.** Keeps GHL mirroring every status; risk of double messages.
   - **Nothing.** D1 only; the table and next action must learn to read D1.
9. **Who gets told what, and how often?** Only PR C.
   - **Portal mail, every 3 days (Recommended).** Email player and editor at each hand-over; reminders every 3 days, plus a board flag.
   - **Portal mail, then weekly.** Same, but the first reminder at 3 days, then every 7.
   - **Players only by mail.** Editors and admins watch their boards; less mail, easier to miss work.
   - **Admin sends reminders.** Board flag and a button; no unattended mail and no scheduler.
10. **Who gets mail about a minor's video?** Only PR C.
    - **Both, 16 or under (Recommended).** Player and guardian, using the portal's existing guardian cutoff; player alone if none is on record.
    - **Both, under 18.** Wider than the guardian cutoff; needs a date of birth for each player.
    - **Guardian only.** 16 or under; the player sees status on their card.
    - **Player only.** Simplest; guardians hear nothing from the portal.
11. **How long are stored files kept?** Confluence says 1 month for the editor's payout; the cost page says delete after approval. Only phase 2.
    - **Raw at approval, final 30 days (Recommended).** Raw goes at approval; final video and CapCut stay 30 days.
    - **Everything for 30 days.** Raw stays too; easier late fixes, higher cost and more footage of minors.
    - **Raw at approval, final kept.** No expiry on the final video and CapCut; storage grows.
    - **All at approval.** Lowest cost; nothing left for the payout reference.

## Retro

This plan's earlier QA fixes are the five in **As built**, under "Fixes from QA, 6 Nov 2026". Plan 0075 has its own rounds 1 to 4. Neither numbering carries over: bugs here are named M1-1 to M1-5, and M1-1 is the bug that plan 0075 calls round 4, bug 1.

**PR 26 merged review, round 1 (M1), 7 Nov 2026 (QA comment 6697183547, head `c233161`, PR A, PR B and main merged): criteria 1-24 and 37, 25 pass, 0 fail. Local run only; the staging run was not done**

Paths are under `apps/portal`. Root causes come from reading the code at `c233161`. Nothing was run for this retro; the behaviour is QA's.

| Bug | Severity | Root cause | Why missed | State |
|---|---|---|---|---|
| M1-1. Video card says "No CV on file yet" after the player approves their CV, until a reload | Minor | `PlayerVideoCard` fetches `/api/player/video` when it mounts and after its own actions (`useBoard`, `video-boards.tsx`, line 178). `CvCard`'s `onChanged` is `router.refresh()` (`player-detail.tsx`, line 178), which renews server props but does not remount the card, and the card takes no props, so it never fetches again. The route's answer is right | Code: the merge with plan 0075 made the route read `player_cvs` (`playerCvLink`), so the CV card can change the video card's answer, and the two cards were not connected. Plan: **As built** records it as still open. Tests: `player-video-api.test.ts` checks the route and `player-video-ui.test.ts` renders the card's view with no effects, so nothing covers both cards together | Open, for the human |
| M1-2. Next Action still asks for footage after sending it, until a reload | Minor | `nextAction` is worked out on the server (`toPlayerView`, `videoStarted`) and comes as a prop. After a submission the card's `onChanged` only calls its own `load()` (`player-video-card.tsx`, line 108). `<PlayerVideoCard />` gets no callback (`player-detail.tsx`, line 134), though `onCvChanged` would do it. Tabs use `pushState`, so changing tab fetches nothing | Code: PR B had no page refresh at all (`341f7a3` and `edb1f95` have no `router.refresh`). Plan 0075 added one for the CV card only. Plan: PR B's Next Action change covers what the server answers, not a page already open. Tests: `player-detail-player.test.ts`, line 148 passes `videoStarted: true` to the pure function; no test covers the change on an open page. `e2e/76-video-boards.spec.ts` is still skipped and does not read Next Action | Open, for the human |
| M1-3. Same final video link twice, for staff and for the player | Cosmetic | Two features show one link. Staff: PR A's Video workflow "Final video" row (`player-detail.tsx`, line 141) and the Highlight video row (line 126). Player: the card's "Final video" (`player-video-card.tsx`, line 71) and the same Highlight video row. The pair came from `edb1f95`, which added `doneVideoUrl` to the row for criterion 19 | Plan: criterion 19 and PR A's scope each ask for a link, and neither says what happens when they match. Code: the `edb1f95` fix did not check what was already on the tab. Tests: `player-detail-ui.test.ts`, lines 112-118 check the row alone | Open, for the human |
| M1-4. Double frame on the video forms' text boxes | Cosmetic | The four fields use `TextareaField` inside `FormField` without `bare` (`video-boards.tsx`, lines 60 and 88; `player-video-card.tsx`, lines 35 and 52). `.field` draws the outer box and the later `.wizard-field textarea` rule draws the inner one (`onboarding.css`, lines 7 and 167). This is the case plan 0047 solved with `bare` | Code: the default mode is the wrong one inside `FormField`, and nothing warns about it. Plan 0047's rule is only in its own plan and the design system README. Plan: this plan doesn't mention it. Tests: the UI tests check labels, not the frame, and the board stories don't render these forms. `/fxp-qa` found it on the first full walk of this build | Open, for the human |
| M1-5. Player's "Highlight video missing" has no button to Assets | Minor | `playerNextAction` returns no `action` for it (`lib/player-detail.ts`, line 189), so the button code in `Overview` has nothing to show. PR B had no buttons on any player Next Action. Plan 0075 added `toAssets` to its CV cases, and the merge kept the video case's plain text | Plan: neither plan asks for a button, and the two were built separately. Tests: `player-detail-player.test.ts`, line 153 expects no action on every case but "Add your CV", so the gap is written in as expected. The admin's version has the button (`player-detail.test.ts`, line 96) | Open, for the owner: QA notes it may be intended |

Fix list: no fixes needed. All five keep QA's severity. No data is lost and no task is blocked: the routes and D1 are right, the player can still send footage, and a reload corrects bugs M1-1 and M1-2.

Seen in this round, from reading the code only, not reproduced:

- **M1-1 and M1-2 should also touch two nearby cases.** Leaving Assets and coming back remounts the card (`player-detail.tsx`, line 62), so that should also correct M1-1. After a player approves their video, the Highlight video row reads `doneVideoUrl` from props, so it should say Not recorded until a reload. QA's report doesn't cover either.
- **M1-3 has a constraint.** Staff need the Video workflow link before `done`, when it is the only one, and a GHL link can differ from the final link, so only a matching pair can be merged. Removing the player's row or the card's link changes what criterion 19 and the 6 Nov fix asked for.

**PR 26 staging, round 2 (S1), 7 Nov 2026 (QA comment 6700076372, head `cb96e57`, `v0.3.30-staging`): 42 passed, 6 failed, 39 skipped; video spec 3 of 3. No bug against this plan**

Paths are under `apps/portal`. The failures are QA's. The reading below is of the code at `cb96e57`; nothing was run for this retro.

| Failing spec | Root cause | Why missed | State |
|---|---|---|---|
| `50-admin:17` | Outdated spec, checked. It looks on the page's default view, Pending (`player-approvals-page.tsx`, line 50). A new submission is saved as `awaiting_payment` (`server/onboarding.ts`, line 165), which plan 0067 lists on its own tab. `70-approval:121` already looks there | Tests: plan 0067 listed `20`, `30`, `40`, `70` and `75` to adjust, not `50` | Outside this plan |
| `20-dashboard:134` | Outdated spec, checked. The button goes to `/onboarding` (`closer-players.tsx`, line 76), as plan 0065 moved it. `20-dashboard:76` says the old address is gone. The next step wants a "Dashboard" tab, and this page has no such tab | Tests: plan 0065 changed the button in `7f802d3` and left this test | Outside this plan |
| `10-access:41`, `20-dashboard:14`, `20-dashboard:48`, `50-admin:26` | Outdated specs, by QA's reasons. Spec lines and `nav.ts` read here, the failures not re-run | Tests: broad locators and old text, as QA lists them | Outside this plan |

Not caused by this PR: against `origin/main` (`52a96f7`) the only e2e change is the new `76-video-boards.spec.ts`, and `closer-players.tsx` and `player-approvals-page.tsx` are unchanged. The same tests at the same lines, with the same button target and default view, are in the three older builds with no `/video` nav entry. Earlier reports differ on one reason: PR 15 put `20-dashboard:48` down to data order, not capitals.

Fix list: no fixes needed. M1-1 to M1-5 stay open for the human.

Still unproven:

- **No run on main.** The older builds carried other unmerged plans, so "fails on main too" is inferred from the code.
- **Steps after each failing line did not run on this build.** Clicking the button and seeing the form is covered only by `20-dashboard:76`, which opens the address directly.
- **`70-approval:121` was skipped here,** so this build's only sign of the row on the Awaiting payment tab is QA's own check.
- **The workflow on staging.** The video spec is read only, so a video walked through it has only the local evidence from M1.
