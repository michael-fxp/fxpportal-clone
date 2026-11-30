# Plan: Automatic Video Highlights editor assignment and admin reassignment

Status: Deployed to staging as v0.3.84-staging (cf5b54b0); local browser QA passed; staging QA partial and full desktop suite not green. PR #104 unmerged; manual merge gate remains. Main and production untouched by this deployment.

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
- [x] Local browser QA: admin review/handovers, old/new editor access, player privacy; desktop and mobile; reviewed PR.
- [x] Human-approved staging reconciliation/deployment and staging desktop QA; partial coverage and harness failures recorded in Retro round 2.
- [ ] Manual merge gate for PR #104. Staging mobile and write-flow coverage remain unverified; see Retro round 2.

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
- Selection replaced by plan 0093 (fewest open videos, random among equals).
- Initial `{}` assigns uniformly from the eligible server pool, with an injectable random seam for deterministic tests. Reassignment requests explicitly carry action, target, expected previous editor and expected stage. Event and update share stage/owner/eligibility predicates in one D1 batch.
- Change editor is admin-only on assigned Ready for Editing, Editing and Revision cards. Stage, original deadline, assets, links, revisions, review timestamps and reminder state stay unchanged. Refusals refresh board/editor data; success retains the modal and refreshes activity.
- Replacement-editor activity starts at the handover event, with legacy assignment/assigned-at fallbacks. Admin history identifies previous/new editors by name; editor payloads contain no account IDs. Start, final submit and CapCut writes also guard ownership inside the batch.
- Unit/API regressions cover pool filtering, deterministic selection, no editors, races, eligibility loss, duplicate/same-editor requests, deadline preservation, history and former-editor access. The read-only Playwright spec checks Next and handover controls; local browser QA is a separate workflow gate.
- Existing notification behavior from issue #89 is preserved; assignment/reassignment adds no notifications or external calls.

Validation: root `pnpm run check` passed (typecheck, lint; 1,121 tests: portal 794, search engine 71, welcome PDF 33, contact sync 24, design system 199; zero failed/skipped). Local browser QA passed all eight criteria. Human approved staging reconciliation, deployment and QA; deployment succeeded and staging desktop results/limitations are recorded in Retro round 2.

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
- Human subsequently approved staging deployment and QA; results below. This reconciliation did not merge the PR or release to production.

### Round 2 — staging (13 Nov 2026)

- Human-approved deployment of `cf5b54b0cbd8fbff7207fc182cd548a5b6dd65f1` as `v0.3.84-staging` succeeded in all four jobs: [deployment run](https://github.com/futxperform/futxperform/actions/runs/43372348402). PR #104 remains unmerged; no main merge or production release. No decision remains open in this plan; the manual merge gate remains.
- [QA report](https://github.com/futxperform/futxperform/pull/104#issuecomment-6845261244) and [sanitized evidence](https://github.com/futxperform/futxperform/pull/104#issuecomment-6845261645): desktop workaround **35 passed, 7 failed, 47 skipped** (89 total). Video spec **3 passed, 0 failed, 2 skipped** in that run. Both real review and active-assigned fixtures were opened: Next without initial picker, missing-files action, Change editor and retained-stage/deadline notice passed. This is partial staging acceptance, not a green full suite.
- Standard setup was blocked: canonical credentials failed sign-in; seeded admin authenticated, but the old `auth.setup.ts` regex requires `admin, account menu` at the end and rejects the valid `Admin Approver, account menu` label. Role-label matching, rather than the actual session role, caused this false rejection. Earlier tests missed the multiword role label. Seeded closer sign-in also failed; credential/account root cause is unproven, so this is unavailable coverage, not an established product auth defect. No credentials/accounts changed.
- QA independently verified an active admin session (`GET /api/auth/get-session` and `/api/videos`, both 200), then used temporary runtime admin/actor fixtures and `--project=desktop --no-deps`; actor role was admin and no closer state existed. No test or product code changed. Generated states/raw reports were removed. The workaround does not establish that standard setup or closer access works.

Seven assertion failures, each observed once, were classified against current source and the PR diff. The affected specs and dashboard/onboarding/approval/navigation source are unchanged by plan 0092 relative to `origin/main`; they establish stale expectations, not an assignment regression. They were not retried; no broader product-clean claim follows.

| Failure | Root cause / expected current behavior | Why missed |
| --- | --- | --- |
| `20-dashboard.spec.ts:14` | Test expects removed subtitle; `CloserDashboardHeader` now renders the heading only. | Old presentation assertion survived the header change; feature-focused assignment checks do not cover dashboard copy. |
| `20-dashboard.spec.ts:48` | `allInnerTexts()` returns visually uppercase column labels; test requires title case. | Test couples logical labels to rendered case; prior checks did not reconcile the presentation expectation. |
| `20-dashboard.spec.ts:67` | Removed Back to Closer Dashboard link is still awaited; current onboarding page has no such link. | Navigation expectation predates current page; comments also retain old wording. |
| `20-dashboard.spec.ts:134` | Button correctly routes to `/onboarding`; assertion still requires retired `/closers/onboarding`, then obsolete tabs. | Test was not updated with plan 0065; a neighboring test already requires the new route. |
| `40-submit.spec.ts:51` | Name/email/no-receipt checks passed; removed Back to My Players link is required by the test. | Legacy navigation assertion remained after the submission/detail flow changed. |
| `50-admin.spec.ts:17` | New synthetic row is `awaiting_payment`; default queue intentionally lists `pending_review` (plan 0067). | Fixture/queue expectation still assumes every new registration is pending review. |
| `50-admin.spec.ts:26` | Current sidebar starts Dashboard, Players, Onboard Player, Approvals; test requires obsolete ordering. | Sidebar test did not follow the Players navigation grouping change. |

- Harness follow-up (outside plan 0092): validate setup using the actual session role or supported role labels; restore a valid closer fixture without changing account/security configuration implicitly; wait for board loading before deciding the generic modal test has no cards. That modal test calls `count()` immediately after navigation and skipped despite the API returning ten videos; the target test successfully opened fixtures. Missing loading synchronization caused the false empty-board skip, missed because the test allows absence to skip rather than proving loading complete.
- Separate scope is needed to repair stale dashboard/submission/admin assertions and credential setup. These are significant **verification blockers**, with no demonstrated critical/major product defect. Do not change product behavior to satisfy retired routes, links, labels or queue rules. **Feature fix list: no fixes needed on present evidence. Minor product bugs: none established.**
- Exact staging gaps: assignment/reassignment POSTs, random pool and zero-editor cases, actual handover audit/assets/deadline retention, former/new editor access, races and eligibility loss, player final-check/revision/approval flow, mobile, notification delivery and general console/network capture were not exercised. Local round 1 and unit/API regressions remain their evidence; staging controls alone do not prove them. Of 47 skips: no closer session 4; payment/approval/closer-approval opt-ins off 31; premature video modal count 1; local-only refresh/import 3; existing unimplemented placeholders 8. No notifications or external workflow invoked for assignment/reassignment.
- Staging artifact left intact: synthetic `onboarding_submissions` row `5f3a35fa-f840-4474-a971-61cd9e279630`, `pwtest-qa104-20261113b@example.test`, status `awaiting_payment`, USD 1,200 total / 500 reported / 700 remaining. No payment link, approval, external mail or GHL workflow invoked. No deletion; production-hardcoded cleanup script was not run. No further staging mutation is implied by this retro.
