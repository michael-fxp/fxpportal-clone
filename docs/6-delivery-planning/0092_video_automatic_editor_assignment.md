# Plan: Automatic Video Highlights editor assignment and admin reassignment

Status: Built, not deployed. Browser QA and review pending.

Replace the initial editor picker with **Next**: passing the admin's review assigns a random eligible editor. Admins can manually change that assignment later.
Issue [#90](https://github.com/futxperform/futxperform/issues/90). Size medium. Branch `feat/0092-video_automatic_editor_assignment`.

## Current state

- `/video` renders `VideoAdminBoardView` (`apps/portal/src/components/video-boards.tsx`); its card modal (`components/video-card-modal.tsx`) shows `AssignForm` only in `admin_review`: Editor dropdown and Assign editor button. `MissingFilesForm` remains the alternative.
- `POST /api/videos/[id]/assign` accepts `{ editorId }` (`app/api/videos/[id]/assign/route.ts`, `assignSchema` in `lib/video.ts`). `nextStatus` permits admin-only `assign`, from `admin_review` to `ready_for_editing`.
- `assignEditor` and `listEditors` (`server/videos.ts`) require active staff with `highlight_editors` hub access. The write repeats eligibility and guards status; `assigned_at` starts the 24–48-hour editing window.
- `player_videos` holds assignment, status, revision and review clocks; `player_video_events` stores moves. Same-status activity currently means CapCut saved. Activity visibility starts at the latest move to `ready_for_editing`, falling back to `assigned_at`; that boundary must recognize reassignment too.
- Plans 0076/0089/0091 govern workflow, two-pane modal/activity and the player's read-only board. Assigned editors alone receive their videos and private footage; editor payloads omit contact data, CV and missing-files notes. Players receive no editor or staff history.

## Scope

In: random initial assignment, manual admin reassignment, accurate activity, race handling, tests and README.
Out: workload balancing, editor self-assignment, notifications, GHL writes, new statuses, redesigning boards, changes to revision limits or the independent final check. Preserve plans 0076/0089/0091 except the assignment behavior explicitly decided here. No merge or production release.

## Approach

- Reuse design-system `Button`, `Dropdown`, `FormField`, `Modal`, `ModalSection`, `ActivityTable`, `KanbanBoard` and the existing action notice/loading pattern. Controls remain inside the card modal.
- Initial review: remove the picker; **Next** sends `{}` to the existing assign route. Server chooses uniformly from `listEditors`, then repeats eligibility in the write. A single eligible editor is valid. No eligible editor: disable Next when known, explain “No eligible editors. Add Highlight Editors access to an active staff member in Users.”; the server independently refuses without moving the video or logging an assignment. A stale list is refreshed after refusal. Never accept a client-selected editor for initial assignment.
- Admin reassignment: a separate “Change editor” form on eligible assigned cards uses the existing editor list and saves an explicit target through the assign route with a discriminated request schema. Keep `assign` and `reassign` rules distinct in `lib/video.ts`; server validates actor, stage, current assignment and target. Exclude the current editor; same-editor requests make no change or event. Do not exclude inactive current editors from being replaced.
- Reassignment stages and workflow result follow question 1; editing clock follows question 2. Preserve photos, clips, final/CapCut links, revision count, review timestamps and reminder state. Reassignment never passes final check, consumes a revision, approves a video or exposes an unapproved final link to the player.
- Write assignment and its event atomically with guards on both expected status and previous editor, plus target eligibility. A stale, duplicate or concurrent request returns a conflict and leaves no misleading event; apply the same guards to the event insert. Revalidate ownership in competing editor mutations so the old editor cannot submit after the handover commits.
- Add explicit assignment/reassignment event metadata in the next numbered additive migration, preserving existing events. Store enough information to distinguish reassignment from CapCut saves and identify old/new editors for admin audit. Use an explicit event boundary for editor history; do not overload the editing deadline timestamp or infer reassignment from a move to Ready for Editing. Legacy videos keep their existing fallback. Public activity shaping omits account IDs and follows question 3.
- Board reload keeps the admin modal open and refreshes editor name, timeline and activity. The former editor loses board, activity, file and mutation access immediately; the new editor receives only the existing editor-safe shape. On reload, an editor modal closes if the card is no longer returned. Player tabs, columns and available actions stay unchanged except any status effect explicitly chosen in question 1.
- Tests: extend `tests/video.test.ts`, `tests/video-api.test.ts`, `tests/video-boards-ui.test.ts`, player video access tests and `e2e/76-video-boards.spec.ts`. Cover deterministic random selection via an injectable selection seam, eligible pool filtering, no editors, concurrent assignment/reassignment, eligibility loss, same-editor requests, former-editor access and the chosen clock/history policy. Verify legacy activity and CapCut rendering. Update portal README, this plan and `PLAN_STATUS.md`; bump portal version. Run root `pnpm run check` before pushing.

## Risks

- Race between editor selection and changed access: repeat eligibility within the guarded atomic write; no orphan activity on refusal.
- Same-status handover confused with CapCut save: explicit event metadata and legacy-compatible activity rendering.
- Lost ownership/privacy after handover: enforce ownership on server reads, files and writes; browser filtering is insufficient.
- Deadline and history currently share assignment assumptions: store the event boundary independently and test the selected policies.

## Todo

- [x] Resolve To confirm and record decisions.
- [x] Add explicit assignment audit metadata and compatible legacy reads.
- [x] Implement guarded random assignment, manual reassignment and request schemas/rules.
- [x] Update activity boundary, rendering and ownership checks affected by reassignment.
- [x] Replace initial picker with Next; add admin Change editor form and empty/busy/error states.
- [x] Update tests, README, version and plan status; run root checks.
- [ ] Browser QA: admin review/handovers, old/new editor access, player privacy; desktop and mobile. Reviewed PR, then staging/merge gates per workflow.

## Acceptance

1. On an admin's In review card, Next replaces the initial editor dropdown. Missing-files feedback still works. Next assigns one eligible editor and moves the card to Ready for Editing; that editor sees the card and timeline.
2. Inactive staff, users without Highlight Editors access, admins and players are never randomly selected. With one eligible editor, that editor is assigned. With none, a clear notice appears and no assignment, move or event occurs.
3. Only admins see Change editor and can call reassignment successfully. Allowed stages and resulting status follow decision 1; other stages refuse without changes. The current editor cannot be selected again.
4. After reassignment, the admin sees the new editor and an accurate reassignment activity entry; prior assets, links and revision count remain. Clock and editor history match decisions 2 and 3. A same-status event never reads “CapCut link saved” unless it really is that event.
5. The former editor no longer receives the card, activity or uploaded files and cannot start, submit or save it. The new editor sees only the permitted video and editor-safe data; neither editor receives contact details, CV or missing-files notes. Non-admin reassignment and guesses at another video fail.
6. Double-clicks, concurrent handovers, and a target losing eligibility do not overwrite newer assignment or produce false activity. A stale editor submit cannot succeed after ownership changes.
7. The player's own Video Highlights board still has the existing columns, privacy and actions. Reassignment does not grant player access to editor names, CapCut or staff history; final check, three revisions and player approval still work.
8. Existing videos and legacy activity still render correctly; no workload balancing or notifications are introduced.

## Decisions

| Question | Decision | Reason / approval |
| --- | --- | --- |
| 1. Handover | **Active; keep stage** — allow changes in Ready for Editing, Editing and Revision only; preserve stage, links and revision count. | Senior Developer routine decision: supports active editing handovers without reopening review or completed work. |
| 2. Deadline | **Keep deadline** — preserve the original `assigned_at` and 24–48-hour window; record handover time independently. | Senior Developer routine decision: preserves the existing delivery commitment and prevents repeated handovers extending it. |
| 3. History | **Their handover onward** — current editor-safe assets and operational note remain; earlier activity is hidden. | Human explicitly approved the recommended option: activity starts at the replacement editor's handover, clarifying plan 0089's assignment boundary. |
| 4. Metadata storage | **Nullable event columns** — additive migration with explicit event kind and old/new editor references; preserve legacy rows. | Human explicitly approved the recommended option: add nullable event columns through an additive migration with legacy-compatible reads. |

## To confirm

None; all decided.

## As built

- Portal 0.3.84; additive migration `0032_video_assignment_events.sql` stores nullable event kind and previous/new editor IDs without rewriting legacy rows. Explicit CapCut events remain distinct from handovers.
- Initial `{}` assigns uniformly from the eligible server pool, with an injectable random seam for deterministic tests. Reassignment requests explicitly carry action, target, expected previous editor and expected stage. Event and update share stage/owner/eligibility predicates in one D1 batch.
- Change editor is admin-only on assigned Ready for Editing, Editing and Revision cards. Stage, original deadline, assets, links, revisions, review timestamps and reminder state stay unchanged. Refusals refresh board/editor data; success retains the modal and refreshes activity.
- Replacement-editor activity starts at the handover event, with legacy assignment/assigned-at fallbacks. Admin history identifies previous/new editors by name; editor payloads contain no account IDs. Start, final submit and CapCut writes also guard ownership inside the batch.
- Unit/API regressions cover pool filtering, deterministic selection, no editors, races, eligibility loss, duplicate/same-editor requests, deadline preservation, history and former-editor access. The read-only Playwright spec checks Next and handover controls; local browser QA is a separate workflow gate.
- Existing notification behavior from issue #89 is preserved; assignment/reassignment adds no notifications or external calls.

Validation: root `pnpm run check` passed (typecheck, lint; 1,121 tests: portal 794, search engine 71, welcome PDF 33, contact sync 24, design system 199; zero failed/skipped). Local browser QA passed all eight criteria; staging tests await the human deployment gate.

## Retro

### Round 1

- Local browser QA passed all eight acceptance criteria on desktop and mobile, including editor handover, retained stage/deadline, history privacy, concurrent handovers and the player's final-check/revision/approval flow. [Screenshot evidence](https://github.com/futxperform/futxperform/pull/104#issuecomment-6844742601).
- A real local uploaded PNG returned 200 for the assigned editor before handover, 404 for that editor afterward, and 200 with identical bytes for the replacement editor.
- No product bugs reproduced; no root cause or missed plan/code/test coverage identified. **No fixes needed.** Minor bugs: none found.
- Root checks passed all 1,121 tests. An authentication-throttle test flaked once; the push retry passed without product changes.
- Limitations: staging and production integrations were not run. Staging remains subject to the human deployment gate; this round establishes local behavior only.

### Staging history reconciliation

- Human approved bringing staging history into PR #104 before staging deployment. Merged `origin/staging` (`5327caf1`); its approved-player changes were already present, so no product content changed. Kept portal version 0.3.84 over staging's older 0.3.76.
- Merged updated `origin/main` (`dd94509b`) to retain approved public CV links. Resolved the video-board overlap by keeping both assignment metadata and the versioned public CV URL. Existing CV regressions remain alongside assignment/privacy coverage.
- Staging deployment and QA remain separate workflow gates; this reconciliation does not release or merge the PR.
