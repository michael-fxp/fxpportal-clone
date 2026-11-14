# Plan: Add clips with a revision request, and drop the repeated header

Status: built, not deployed (portal 0.3.88).

Issue #92 (Lark notes, 12 Nov 2026). In Player review the player can only type what should change. If they forgot a clip they have no way to send it. They need to add more clips (several at once) along with the revision request. The modal header also shows "Ready for your review" twice.

## Current state

- `apps/portal/src/components/player-video-board.tsx`:
  - `RevisionForm` (note + "Request a revision") posts `{ decision: "revise", note }` to `/api/player/video/decision`.
  - `PlayerVideoDetail` shows it for `player_review` when `revisionsLeft > 0`.
  - `FootageList` (file picker that takes several files at once, plus "Add a link", one row per item with title, timestamps and length) and `sendFile` (XHR to `/api/player/video/upload`) are only used by `SubmissionForm`.
- **Repeated header (settled from the screenshot):** `PlayerVideoModal` puts the column name (`Icon board` + column title) and a `StatusBadge` with `PLAYER_VIDEO_LABEL[status]` in the eyebrow. In `player_review` both read "Ready for your review". The admin/editor modal (`video-card-modal.tsx` line ~297) is a separate component and is not changed.
- `src/lib/video.ts`: `decisionSchema` (approve | revise + note), `request_revision` player_review to revision, `MAX_REVISIONS = 3`, `CLIPS_MAX = 10`, clip schema (title/timestamps rule `CLIP_RULE`, `durationSeconds`).
- `src/server/videos.ts`: `decidePlayerVideo` batch = event (note) + UPDATE guarded on status and `revision_count`. `fileIf` inserts a `player_video_files` row only `WHERE status = ?`. `submitPlayerVideo` builds clip rows from `resolveFootage`.
- `src/server/video-files.ts`: `storeFootage` (100 MB clip, streams to R2 under `videos/<contact>/`, checks type and first bytes), `resolveFootage` (matches uploaded links to the player's own R2 keys, issue #88).
- `src/app/api/player/video/decision/route.ts`: `withOwnVideo`, `parsedBody(decisionSchema)`, `decidePlayerVideo`.
- `src/server/notifications.ts`: `revision` move notifies player, admins, and the assigned editor (`video_revision_editor`, plan 0094).
- `video-card-modal.tsx` `FootageStrip` lists all `clip` rows for admin and editor; the activity log shows the note.
- Tests: `apps/portal/tests/player-video-api.test.ts`, `player-video-ui.test.ts`, `player-video-upload.test.ts`, `video-api.test.ts`, `video.test.ts`.

## Scope

In: optional added clips (upload, several at once, or link) in the revision form; server stores them in the same batch as the revision; editor notice and activity say how many clips were added; header shown once; tests; README Video line; PLAN_STATUS; portal 0.3.88.
Out: adding clips outside `player_review`; deleting or replacing existing clips; photos; revision limit or count; editor/admin upload flows; GHL writes; schema change.

## Approach

- **Header.** In `PlayerVideoModal`, show the `StatusBadge` only when its text differs from the column title (in practice: hidden in player_review, where both say "Ready for your review"). Column label stays. Admin/editor modal untouched.
- **Schema.** `decisionSchema` revise branch gets `clips: z.array(clip).max(...).prefault([])`, reusing the submit clip schema (same title/timestamps rule, Q3). Approve stays `{ decision: "approve" }` only (strict).
- **Cap (Q2).** Existing clips + added clips must be at most `CLIPS_MAX` (10). The server counts current `clip` rows; refuses 400 "You can have at most 10 clips." The form's picker max is `CLIPS_MAX - video.clips.length`.
- **Server.** Decision route resolves added clips with `resolveFootage` (own R2 keys only; another contact's key is refused as on submit). `decidePlayerVideo` adds `fileIf(..., "player_review", "clip", ...)` per clip to the same batch, before the guarded UPDATE, so a stale or double request inserts nothing (the UPDATE is last; `finish` checks it). Existing clips are kept. `MAX_REVISIONS` and `revision_count` logic unchanged. Note stays required (Q1).
- **Upload.** Same `/api/player/video/upload` and `storeFootage` (100 MB, `videos/<contact>/`, rate limit 60). The route has no video status gate today (it stores, the form links), so no change; the status guard is on the linking insert.
- **UI.** `RevisionForm` reuses `FootageList kind="clip"` (design system `UploadDropzone`, `MediaThumbnail`, `Progress`), under the note, labelled "Add clips" (optional), help "Forgot a clip? Add it here." Button disabled while uploading or with a failed upload (same rule and notice as `SubmissionForm`). Notice under the button.
- **Notice and activity (Q4).** The revision event note stays the player's note. When clips were added, the editor and admin revision notices get body "The video is back with you for a revision. {n} new clip(s) added." (extend the existing `video_revision_editor` / `video_revision_requested` copy, no new notice type). Activity row text: "Asked for a revision, added {n} clip(s)" (count derived from clip rows whose `created_at` equals the event time, both written with the same `now` in one batch; no column, note unchanged).
- **Editor view.** `FootageStrip` already lists every clip; added clips appear at the end in upload order. No marking (Q4 option covers it).
- **Tests:** schema (revise with 0, 1, many clips; bad clip; approve with clips refused); API: clips stored only in player_review, cap with existing clips, another contact's key refused, stale double submit stores nothing, revision count +1 once; UI markup: badge hidden when equal, form shows "Add clips", picker accepts multiple; notice copy with count.
- Docs: README Video line, PLAN_STATUS row, portal 0.3.88.

## Risks

- Orphan R2 files if the player uploads then closes the modal (Q5). Same accepted risk as issue #88; files stay private under the player's prefix.
- Linking widened to a new status. Mitigation: insert guarded on `status = 'player_review'`, own prefix only via `resolveFootage`; tests.
- Race: two tabs request a revision. Mitigation: inserts and UPDATE in one batch guarded on status; `revision_count` guard unchanged.
- Hiding the badge where it helps. Mitigation: only when the text equals the column title.

## Todo

- [x] Header: hide equal `StatusBadge` in `PlayerVideoModal`.
- [x] `decisionSchema` revise clips; cap check.
- [x] `decidePlayerVideo` clip inserts; decision route `resolveFootage`.
- [x] `RevisionForm` with `FootageList`.
- [x] Notice copy and activity text with clip count.
- [x] Tests; README; PLAN_STATUS; portal 0.3.88; `pnpm run check`.

## Acceptance

1. A player opens their video in Player review: the top line shows "Ready for your review" once (column label), not twice.
2. The revision form shows the note box, an "Add clips" picker and "Add a link"; choosing three video files at once adds three rows, each with a progress bar.
3. Requesting a revision with a note and two uploaded clips moves the card to Editing your changes, uses one revision ("2 of 3 revision requests left" next time), and an admin and the assigned editor see the two new clips after the old ones in the card's footage.
4. Requesting a revision with a note and no clips works exactly as today.
5. Without a note, the request is refused with the same message as today, and no clip is stored.
6. While a clip uploads, or after one failed, "Request a revision" cannot be sent; the failure shows under its row.
7. A clip over 100 MB or of the wrong type is refused with today's upload messages.
8. With 8 clips on the video, the picker accepts at most 2 more; a forced request with 3 is refused and stores nothing.
9. The assigned editor's bell notice and the activity log say how many clips were added.
10. Approve video is unchanged; a player cannot add clips in any other status (API refuses).
11. A player cannot attach another player's uploaded file (refused as on submit); other players, editors and staff see nothing new.
12. Clips sent with a submission (before Player review) are not changed or lost.

## Decisions

| # | Question | Choice | Reason |
|---|---|---|---|
| 1 | Clips needed | Optional, note still required | Forgotten clip is the exception; keeps today's note rule and acceptance 4-5 unchanged. |
| 2 | Clip cap | Whole video at most 10 (CLIPS_MAX) | Same limit editors already work with; no new constant. |
| 3 | Clip details | Same as submit: title or timestamps rule | Reuses the submit clip schema; editor gets the same context per clip. |
| 4 | Editor sees | Count in editor/admin notice and activity log | No migration (a "New" tag needs a column); extends the 0094 notice, no new notice type. |
| 5 | Orphan files | Accept, as in issue #88 | Already accepted risk; files private under the player's prefix; no new route or job. |

## To confirm

None; all decided.

Settled without a question: which header repeats (screenshot: column label and status badge both "Ready for your review"); upload path is today's 100 MB `storeFootage`, not the 0094 chunked editor upload (player clips already use it).

## As built

- Header: `showsStatusBadge(status)` in `player-video-board.tsx` hides the modal badge when it equals the column title. Player columns are titled from `PLAYER_VIDEO_LABEL`, so in practice the badge now shows only for `uploaded` (column "In review"); admin/editor modal unchanged.
- `decisionSchema` revise: `clips` (submit clip schema and `clipProblem` rule, max 10, default []); approve stays strict. `CLIPS_CAP` = "You can have at most 10 clips."
- Decision route resolves added clips with `resolveFootage` (now takes `{ photos, clips }`); `decidePlayerVideo` counts existing clips (400 over the cap) and inserts each with `fileIf(..., player_review)` in the same batch before the guarded UPDATE.
- Notices: `videoNotices(to, actor, addedClips)` appends " {n} new clip(s) added." to the admin (`video_revision_requested`) and editor (`video_revision_editor`) bodies.
- Activity: the existing revision text is kept and extended: "Player asked for changes, added {n} clip(s)" (plan wording "Asked for a revision" not used, to leave the no-clip row unchanged). Count: see fix round 1.
- `RevisionForm` reuses `FootageList` (legend "Add clips (optional)", "Forgot a clip? Add it here.", max `CLIPS_MAX - existing`); send disabled while uploading or after a failed upload, same notice as submit.
- Fix round 1: the cap check reads status, revision count and clip count in one query; a request whose row moved since it was read is stale (409), so the cap 400 applies only while the video can still take the decision. Added clips get IDs `{eventId}:clip-{n}` and the activity count matches on that prefix (no migration), so the first clips added count and seeded/legacy rows never do.
- Tests: `tests/player-video-upload.test.ts` (schema; race regression forcing the loser's read after the winner commits; first-clips activity regression; API: status, note, foreign key, cap, double submit, order, notices, activity; no-clip path), `tests/player-video-ui.test.ts` (badge rule, form markup, multiple picker, full cap).

## Retro

Round 1 (QA on PR #110: 11 pass, 1 partial, criterion 7 over 100 MB checked by unit test only).

- **Major: double revision with clips can return 400 instead of 409.** Root cause: `decidePlayerVideo` runs the clip cap check (counts existing clips, 400) before the status guard, so the second of two concurrent submits sees the first one's clips and fails on the cap path, not the "already decided" path; the outcome depends on timing. The test "a double submit counts once" fails about half the runs (statuses [200,400]), so it can fail `pnpm run check` and block any developer's push. Why missed: the plan listed the double submit only as a count check and gave no order for the checks; the test passed on the build run and was not repeated.
- **Minor: activity row omits the clip count on a video's first clips.** Root cause: the "only when an older clip exists" rule, added to keep seeded rows from counting, also drops the count when the player had no clips before. The bell notice has no such rule and is correct. Why missed: the activity test seeds an existing clip, so the no-prior-clip case was never checked.
- Outside scope: the admin/editor modal header also repeats "Revision"; the plan left that modal unchanged on purpose.
