# Plan: Video Highlights Next picks the editor with the fewest open videos

Status: Built, not deployed (portal 0.3.85); To confirm: none (owner decision recorded below).

Follow-up to issue #90 / PR #104 (plan 0092). Next on an In review card now picks the eligible editor with the fewest open videos, random among equals, instead of uniformly at random. Spreads work evenly.

## Current state

- `assignEditor` in `apps/portal/src/server/videos.ts` (initial branch, `input = {}`): `listEditors()` then `editors[Math.floor(random() * editors.length)]`; injectable `random` seam. Eligibility re-checked inside the guarded event+update D1 batch.
- Only caller that auto-picks: `apps/portal/src/app/api/videos/[id]/assign/route.ts` (Next). Reassign (`action: "reassign"`) takes an explicit editor and is unaffected.
- Open statuses: `REASSIGN_STATUSES` in `apps/portal/src/lib/video.ts` = `ready_for_editing`, `editing`, `revision`.
- Test: `apps/portal/tests/video-api.test.ts` "random assignment: selection seam ...".
- README Video line says Next "assigns a random active staff member".
- Portal 0.3.84.

## Scope

In: the initial auto-pick only; tests; README; 0092 As built pointer; PLAN_STATUS; version bump.
Out: reassign stages, deadline on reassign, history cut-off, UI wording, notifications (all stay as #104 built them). No UI change. No migration (counts come from `player_videos.status` and `assigned_editor_id`, existing columns).

## Approach

- New server helper `pickEditor(database, random)` in `videos.ts`, one query:
  `SELECT a.id, COUNT(v.id) AS open FROM account a JOIN user_hub_access h ON h.user_id = a.id AND h.hub = 'highlight_editors' LEFT JOIN player_videos v ON v.assigned_editor_id = a.id AND v.status IN (<REASSIGN_STATUSES bound>) WHERE a.role = 'staff' AND a.status = 'active' GROUP BY a.id ORDER BY open, a.id`.
  Status keys bound from `REASSIGN_STATUSES` (single source; no literals). Keep the minimum-count group, pick `group[Math.floor(random() * group.length)]`. The tie-break stays in JS so the existing `random` seam keeps tests deterministic (rather than SQL `random()`).
- `assignEditor` initial branch uses `pickEditor`; empty result throws `NO_EDITORS` (409) as today. The reassign branch keeps `listEditors()` validation.
- Race safety: unchanged guarded batch (stage, owner, eligibility) still writes event and update together or neither. Two Nexts on different videos at the same moment may both pick the same least-loaded editor (count off by one); accepted, it self-corrects on the next pick. No lock needed; a double click on the same video still yields one assignment.
- Comment on `assignEditor` updated ("fewest open, random among equals").
- Docs: README Video line ("Next assigns the eligible editor with the fewest open videos (Ready for editing, Editing, Revision), random among equals"); 0092 As built gets a line "Selection replaced by plan 0093"; PLAN_STATUS row; portal 0.3.84 -> 0.3.85.

## Risks

- Count includes videos of editors who lost access: irrelevant, only eligible editors are grouped. 
- `done`, `final_review`, `player_review` intentionally not counted (owner's definition of open). 
- Tie-break bias: none if `random` is uniform over the minimum group.

## Todo

- [x] `pickEditor` query + min-group random tie-break in `videos.ts`; wire into initial `assignEditor`.
- [x] Tests in `video-api.test.ts`: rename/extend the selection test (below).
- [x] README Video line; 0092 As built pointer; PLAN_STATUS; portal version 0.3.85.
- [x] `pnpm run check` at repo root.

## Acceptance

1. Editors A (2 open), B (0 open), C (1 open): Next assigns B, for any `random` value (test).
2. A and B both 0 open, C 1: `random` 0 assigns the first of A/B by id, 0.999999 the second; C never (test).
3. Videos in Final check, Player review, Done or Uploaded/In review do not count toward an editor's load (test).
4. Disabled, non-staff or no-hub accounts are never picked even with 0 open (test).
5. No eligible editors: Next refused with the existing "No eligible editors" message, no event, status unchanged (test).
6. Double Next on one video: one assignment, one event; eligibility lost mid-write: 409, no event (existing tests still pass).
7. Change editor (reassign) behaves exactly as in 0092: explicit choice, stage and deadline kept (existing tests pass).
8. In the browser, `/video`: pressing Next on an In review card moves it to Ready for editing with the least-loaded editor's name shown; no UI text changed.

## As built

- Portal 0.3.85. `pickEditor` in `apps/portal/src/server/videos.ts` runs the single grouped query, open statuses bound from `REASSIGN_STATUSES`; the minimum-count group is ordered by id and the existing `random` seam picks within it. Initial `assignEditor` uses it (empty: `NO_EDITORS`, 409); reassign keeps `listEditors()` validation. Guarded batch unchanged.
- Tests: new "fewest open videos (plan 0093)" test in `apps/portal/tests/video-api.test.ts` covers acceptance 1 to 5; the existing selection test (renamed, no longer "random") and handover tests cover 6 and 7. No UI text changed (acceptance 8 left for browser QA).

## Decisions

| Question | Decision | Reason / approval |
| --- | --- | --- |
| 1. Selection rule | **Fewest open videos** (Ready for editing, Editing, Revision), random among equals. | Owner decision, recorded in the Brief. |
| 2. Tie-break location | JS over the minimum group, using the existing injectable `random` seam. | Senior Developer routine: deterministic tests, same server-side pick. |
| 3. Concurrency | Existing guarded batch; off-by-one load on simultaneous Nexts accepted. | Senior Developer routine: small team, self-correcting. |

## To confirm

None.
