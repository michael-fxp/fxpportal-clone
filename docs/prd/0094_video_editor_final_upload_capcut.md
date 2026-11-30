# Plan: Editor uploads the final video and a CapCut file; revision requests notify the editor

Status: built, not deployed (portal 0.3.86, branch `feat/0094-video_editor_final_upload_capcut`).

Issue #91. The highlight editor uploads the final edited video in the portal (today: a pasted link) and must add a CapCut file or link with it. A player's revision request also notifies the assigned editor. Admins are already notified on send to final check (main, #101): noted, not rebuilt.

## Current state

- `apps/portal/src/lib/video.ts`: `finalSchema` = optional `finalUrl` and `capcutUrl` links, at least one. `submit_final` editing/revision -> final_review, editor or admin. `CAPCUT_STATUSES` = editing, revision, final_review, player_review. `finalLinkVisible` = player_review, done.
- `apps/portal/src/app/api/videos/[id]/final/route.ts`: `finalUrl` -> `submitFinal` (final + optional capcut rows); `capcutUrl` alone -> `saveCapcut` (no move, `capcut` event).
- `apps/portal/src/server/videos.ts`: files in `player_video_files` (`kind` already allows `final`, `capcut`; `file_key` column exists). Player read (`kind IN ('photo','clip','final')`) hides CapCut and blanks `finalUrl` until `finalLinkVisible`.
- Uploads (#88): `apps/portal/src/lib/video-files.ts` (types jpg/png/webp/mp4/mov/webm, magic-byte check, `MAX_VIDEO_BYTES` 100 MB = Workers body limit, IDs `<32 hex>.<ext>`, key `videos/<contactId>/<id>`), `apps/portal/src/server/video-files.ts` (`storeFootage` streams one raw body to the private R2 bucket, 413 before reading; `footageKeyFor`: player = any key in own folder with no row check, admin = any linked row, editor = rows of videos assigned to them; `serveFootage` with private headers and Range). Route `POST /api/player/video/upload` is player only; `GET /api/player/video/files/[id]` serves all viewers.
- Notifications (`apps/portal/src/server/notifications.ts`): audiences `player`, `admins`; `revision` already tells the player and (when the player asked) admins; `final_review` tells admins. `canUseNotifications` = players and admins only, so highlight editors (staff with hub `highlight_editors`) have no bell today.
- UI: `apps/portal/src/components/video-card-modal.tsx` final form = two link fields; `apps/portal/src/components/player-video-board.tsx` shows "Open final video" link. Editors work on `/video/editing`.
- Portal 0.3.85.

## Scope

In: final video upload (editor/admin), CapCut file or link (required, see Q2/Q3), private storage and access for both, player plays the uploaded final once visible, editor notice on player revision request, editor bell, tests, README Video line, PLAN_STATUS, version 0.3.86.
Out: GHL write of the final link, email/WhatsApp, 3-day no-reply, revision limits/statuses, auto-assignment, state machine changes, admin final-check notice (exists).

## Approach

- **Storage (chunked, D1).** Final up to 2 GB, CapCut zip up to 500 MB, both sent in parts through the Worker using R2 multipart on the existing bucket binding (no new secret, no presigned URLs). Routes under `/api/videos/[id]/files` (same origin, rate limit, editor assigned to the video or admin, status in `CAPCUT_STATUSES`):
  - `POST ?kind=final|capcut` with `{ size, name }`: checks type by extension and limit (413 over limit, 415 wrong type), creates the multipart upload (`createMultipartUpload`), returns `{ id, uploadId, partSize }`. Key `videos/<contactId>/edits/<id>`: outside the player's folder root, so the player branch of `footageKeyFor` can never reach it by ID.
  - `PUT /[fileId]/parts/[n]?uploadId=`: one part per request, fixed 50 MB parts (under the 100 MB Workers body limit; R2 needs equal parts of at least 5 MB except the last), max 41 parts for 2 GB. Part 1 is magic-byte checked (final = mp4/mov/webm as today; capcut = zip `PK\x03\x04`); a bad part 1 aborts the upload (415). Returns the part ETag.
  - `POST /[fileId]/complete` with the part list: completes, then `head` checks size against the declared size and limit (else delete, 413).
  - `DELETE /[fileId]?uploadId=`: aborts (cancel in the UI).
  - Retry/resume: the client retries a failed part up to 3 times with backoff; parts already acknowledged are not resent while the page is open. No resume across a page reload (the upload restarts).
  - File stays unlinked until the final form is sent (as #88).
- **Access.** `footageKeyFor`: player branch also accepts an `edits/` key only when the row is `kind = 'final'` of their own video and `finalLinkVisible(status)`; never `capcut`. Editor and admin branches unchanged (row + assignment). `serveFootage` headers unchanged (Range already supports large files); capcut served as `attachment` (download), final `inline`.
- **Schema.** `finalSchema` gains `final` and `capcut` each as an upload ID or link (Q1, Q2); `refine` requires CapCut unless the video already has a capcut row (Q3); a CapCut sent with a later final replaces the old row. `submitFinal` stores `file_key` for uploads (resolve + `head` like `resolveFootage`, else "upload gone" 400). `saveCapcut` keeps working for a later replacement.
- **Notifications.** New audience `editor` = `player_videos.assigned_editor_id` at the time of the move (still active, not the actor). `revision` with `actor.kind === "player"` adds `{ audience: "editor", kind: "video_revision_editor", title: "{player} asked for changes", body: "The video is back with you for a revision." }`, href `/video/editing`. `canUseNotifications` adds staff with hub `highlight_editors` (bell, page, API).
- **UI.** `video-card-modal.tsx` final form: DS upload field for the final (the #88 upload component extended with a chunked mode: progress across parts, per-part retry, Cancel), plus a CapCut file-or-link field using the same chunked mode; CapCut field marked optional with "Already added" when the video has one; submit disabled until both present; errors under the button (alerts-below-buttons). `player-video-board.tsx`: an uploaded final renders a `<video controls>` via `MediaThumbnail kind="clip"`; a link final keeps "Open final video" (Q5). Admin/editor modal shows the CapCut download or link.
- **No migration** (`kind` and `file_key` already exist).
- **Tests** (`apps/portal/tests/video-api.test.ts`, notifications, video-files): upload permissions on create, part, complete and abort (assigned editor yes, other editor/player/none 403/404), type/size 413/415 (declared size, bad part 1, completed size mismatch), part/complete/abort against an R2 multipart stub, CapCut required once then optional, player cannot GET final before player_review nor capcut ever, CapCut required, editor notice recipient and href, editor bell gating; portal DS markup tests.
- Docs: README Video line, PLAN_STATUS row, version 0.3.86.

## Risks

- Highlight videos may exceed 100 MB (Workers body limit). Mitigation: 50 MB parts through R2 multipart, link fallback kept.
- R2 storage and transfer cost: finals up to 2 GB and zips up to 500 MB per video add storage (R2 has no egress fee; Class A operations per part). Mitigation: hard limits, one final and one CapCut linked per video; replaced files deleted on send.
- Abandoned multipart uploads and unlinked completed files hold storage. Mitigation: abort on Cancel and on a failed check; an R2 lifecycle rule to abort incomplete multipart uploads after 1 day (owner sets it on the existing buckets, no new bucket); unlinked `edits/` objects follow the same cleanup as #88 unlinked footage.
- Flaky connections on big uploads. Mitigation: per-part retry (3 tries with backoff); no resume across reload, stated in the UI.
- Spoofed type on later parts (only part 1 is magic-byte checked). Mitigation: private bucket, served only to the assigned editor and admins (and final to its player), capcut always as `attachment`.
- CapCut desktop projects are folders, not single files. Mitigation: accept a zip or a CapCut share link (Q2).
- Leaking the final early or the CapCut file to the player. Mitigation: `edits/` prefix plus row and status check; tests.
- Editor bell exposes notifications to a new role. Mitigation: hub-gated, own rows only (existing per-account reads).
- Reassigned mid-revision: notice goes to the editor assigned at the move; the handover editor sees it on the board.

## Todo

- [x] Kind-aware types/limits in `video-files.ts` (final 2 GB video, capcut 500 MB zip, 50 MB parts), `edits/` key, player access rule.
- [x] Chunked routes (create, part, complete, abort) under `/api/videos/[id]/files` with permissions and rate limit.
- [x] Chunked mode in the upload component (progress, retry, cancel).
- [x] `finalSchema`, `submitFinal`/`saveCapcut` with `file_key`.
- [x] `editor` audience, revision notice, `canUseNotifications` for highlight editors.
- [x] Modal final form with uploads; player board plays uploaded final.
- [x] Tests; README; PLAN_STATUS; portal 0.3.86; `pnpm run check`.

## Acceptance

1. As the assigned editor on a card in Editing, the final form lets me upload an mp4/mov/webm up to 2 GB (sent in parts with one progress bar) or paste a link; with a CapCut zip (up to 500 MB) or link added, Send moves the card to Final check.
2. Without a CapCut file or link on a video that has none, Send stays disabled and the API refuses with a clear message under the button; on a revision of a video that already has one, Send works without a new CapCut, and a new one replaces it.
3. A non-video file as the final, a non-zip CapCut file, or a file over its limit is refused with a message; nothing is linked and the multipart upload is aborted.
3a. If a part fails, it is retried; Cancel aborts the upload and nothing is stored.
4. Another editor, a player, or a signed-out user cannot upload to that video (403/401) and cannot open its final or CapCut file (404).
5. Admins get "Final video from {player}" when it is sent (unchanged).
6. Admin in Final check can play the final and download/open the CapCut item.
7. The player sees no final while in Editing/Final check (the file URL answers 404 for them), and after the check passes plays the final inline on their Video Highlights card.
8. The player never sees the CapCut item, in the UI or by its file URL.
9. When the player asks for changes, the assigned editor gets a bell notice that opens `/video/editing`; admins still get theirs; the player still gets "Your revision has started".
10. An admin returning a card from Final check does not notify the editor via this new notice.
11. A video whose final is an old link still shows "Open final video" to the player and the link to admins (per Q5).
12. Private headers and Range on uploaded files are unchanged (tests).

## As built

- `src/lib/video-files.ts`: `EditKind`, limits (`MAX_FINAL_BYTES` 2 GB, `MAX_CAPCUT_BYTES` 500 MB, `PART_BYTES` 50 MB), `editType` (by extension), `zipMatches`, `editKey` (`videos/<contact>/edits/<id>`), `servedType`; file IDs may end in `.zip`, and `kindOfId` answers `capcut` for them.
- `src/server/video-files.ts`: `editTarget` (assigned editor or admin, else 404; status in `CAPCUT_STATUSES`, else 409), `startEditUpload`, `uploadEditPart` (part 1 magic-byte check, abort on a bad one), `completeEditUpload` (size check, delete on mismatch), `abortEditUpload`. `footageKeyFor` player branch: never a zip; an `edits/` file only through the `final` row of their own video once `finalLinkVisible`. `serveFootage` serves a zip as `attachment`.
- Routes: `POST /api/videos/[id]/files?kind=`, `PUT /api/videos/[id]/files/[fileId]/parts/[n]?uploadId=`, `POST .../[fileId]/complete`, `DELETE .../[fileId]?uploadId=`; rate limit 400 requests per hour per account (`src/server/video-edit-route.ts`).
- `finalSchema` takes an upload URL of the right kind or a link for `finalUrl` and `capcutUrl` (field names kept). `submitFinal` requires a CapCut item unless the video has one (`CAPCUT_REQUIRED`), stores `file_key`, replaces the old final and CapCut rows in the same guarded batch and deletes replaced `edits/` objects after it; `saveCapcut` replaces likewise.
- Notifications: audience `editor` (`v.assigned_editor_id`), `video_revision_editor` on a player's revision only, href `/video/editing`; `canUseNotifications` adds staff with `highlight_editors`.
- UI: `EditItemField` in `video-card-modal.tsx` (DS `UploadDropzone`, `Progress`, Cancel, link field) with the browser loop in `src/lib/chunked-upload.ts` (3 tries per part with backoff, abort on cancel or refusal). Progress moves per completed part (50 MB steps). Staff modal plays an uploaded final in a clip tile and offers "Download CapCut project"; the player's card plays an uploaded final, a final link stays "Open final video".
- Tests: `tests/video-final-upload.test.ts` (new), updates in `video-api`, `notifications`, `player-video-api`, `video-boards-ui`, `player-video-ui`.
- Not done here (human step): the R2 lifecycle rule that aborts incomplete multipart uploads after 1 day on the existing buckets. Unlinked completed `edits/` objects have no cleanup, as #88 footage.

## Decisions

| # | Question | Choice | Reason |
|---|---|---|---|
| 1 | Final video source and size | Upload or link, chunked R2 multipart up to 2 GB through the Worker binding | Owner: highlight finals exceed 100 MB; no new secret |
| 2 | CapCut item | A zip file up to 500 MB (chunked, same path) or a CapCut share link | Recommended (owner's standing preference); projects are folders, so zip or link; 500 MB because the shared chunked path lifts the 100 MB cap and project zips with media run large |
| 3 | When CapCut is required | Once per video: required unless the video already has one; a later send may replace it | Recommended (owner's standing preference); avoids re-uploading on each revision, keeps the latest |
| 4 | Editor revision notice | Assigned editor only, href `/video/editing`; bell for highlight editors | Owner |
| 5 | Existing final links | Keep showing them as links; new sends upload or link | Owner |
| - | Access rule (Approach) | Approved: `edits/` folder; player opens only the final row once `finalLinkVisible`; never capcut; assigned editor and admins open both | Owner |

## To confirm

None; all decided.

<!-- Original questions kept for reference -->

1. **Final video source and size**
   - Upload or link, upload capped at 100 MB (Workers body limit, as #88) (Recommended)
   - Upload only, 100 MB
   - Upload or link, chunked R2 multipart for files up to 2 GB (more work, no new secrets)
   - Upload only via presigned R2 URLs (new R2 API token secret, larger files)
2. **CapCut item**
   - A zip file up to 100 MB or a CapCut share link (Recommended)
   - CapCut share link only
   - Zip file only
   - Any file type up to 100 MB, or a link
3. **When CapCut is required**
   - Once per video: required unless the video already has one; a later send may replace it (Recommended)
   - On every final send
   - Only on the first send; never replaceable on revisions
   - Not required by the API, only prompted in the UI
4. **Editor revision notice**
   - The currently assigned editor, href `/video/editing`; highlight editors get the bell (Recommended)
   - Assigned editor plus every highlight editor
   - Assigned editor, href to the card (`/video/editing?video=<id>`, deep link new work)
   - No bell for editors; board badge only
5. **Existing final links (staging/seed)**
   - Keep showing them as links; new sends upload (Recommended)
   - Hide old links; require re-upload on next send
   - Migrate: download linked files into R2
   - Delete old final rows on staging/seed

## Retro

### Round 1 (QA: 13/13 criteria pass; no critical or major bugs)

1. **Minor: an uploaded final shows an empty preview in the form until Send.** Root cause: `footageKeyFor` serves an `edits/` file only through a stored `final` row, so the file address of a completed but not yet sent upload returns 404 and `EditItemField` renders the player against it. Missed because the plan defined access per stored row and did not specify the form's pre-send preview; tests cover serving after Send only.
2. **Cosmetic: the editor revision notice has no icon in `apps/portal/src/components/notifications.tsx`.** Root cause: the new type `video_revision_editor` was added to the server and copy but not to the client icon map, which falls back silently. Missed because the plan's Todo listed the server notification only and the notification tests assert text and href, not the icon.
3. **Cosmetic: cancelling an upload shows the red error "Upload cancelled."** Root cause: the abort in `chunked-upload.ts` rejects like a failure, and `EditItemField` shows every rejection as an error. Missed because the plan treated Cancel as an abort path, not a user state; tests check that cancel aborts, not what the user sees.
4. **Note, criterion 9:** the player gets no notice after their own revision request. Same as main and out of scope; no change.
