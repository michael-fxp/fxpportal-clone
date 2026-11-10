# Plan: CV Upload progress steps

Status: built, not deployed (portal 0.3.50).

Show the design system's `ProgressSteps` on every CV Upload page (plan 0075), like onboarding does, so the player and the admin see where the CV is and what comes next.
Branch `feat/0085-cv_upload_progress_steps`, from `main` (0075 was merged to `main` in #25 before the build, so no stacking was needed). Size small. No API, D1 or migration change.

## Current state

- Onboarding: `src/lib/onboarding-progress.ts` maps status to `{ steps, current, error }`; `src/components/onboarding-steps.tsx` wraps `ProgressSteps` in a `Card`; tested in `tests/onboarding-progress.test.ts`.
- CV rules: `src/lib/cv.ts` (`CvStatus`, `CvSource`, `CV_STATUS_LABEL`, `CV_PLAYER_LABEL`, `canMoveCv`). Statuses: `not_started` (no row), `own_check`, `own_failed`, `form_sent`, `for_review`, `ready_for_player`, `revision_requested`, `approved`.
- CV pages:
  - Player: `CvCard` in `src/components/cv-card.tsx`, on the Assets tab of `/player` (`player-detail.tsx`, not admin).
  - Admin: `CvAdminSummary` (same file) on the Assets tab of `/players/[id]`; `/cv-review/[id]` (`src/components/cv-review-detail.tsx`); the `/cv-review` queue (a list, many players).
- The link step (public CV link, after 0077 part 1) is not built.
- Open minor bug from 0075 QA: on `/cv-review/[id]` the action's `Alert` sits at the bottom of the Next step card, below the fold on a short screen.

## Scope

In:
- `src/lib/cv-progress.ts`: `cvProgress(status, source, actor)` and the step list(s).
- `CvSteps` card in `src/components/cv-steps.tsx`, beside `onboarding-steps.tsx`.
- Steps on the player `CvCard`, the admin `CvAdminSummary` and `/cv-review/[id]`.
- Unit tests `tests/cv-progress.test.ts`; portal version bump; `PLAN_STATUS.md`.

Out:
- The `/cv-review` queue (one row per player; the status badge stays).
- Any change to `canMoveCv`, routes, D1, emails, Next Action or `ProgressSteps` itself.
- A "CV link" step (unless decision 5 says otherwise) and the link step itself.
- A generic `FlowSteps` refactor of `OnboardingSteps` (one extra 5-line card is cheaper than touching onboarding's tested pages).

## Approach

**Steps (recommended, decision 1): one shared list of four, both sources.**

| # | Title | Player description | Admin description |
|---|---|---|---|
| 1 | Add your CV / CV added | Upload yours or use the CV form | Player uploads or uses the form |
| 2 | Team check | We check or prepare it | Check or prepare the PDF |
| 3 | Your review / Player review | Approve or ask for a change | Player approves or asks for a change |
| 4 | Approved | Your CV is ready | Done |

Titles are short nouns; step 4 never mentions a link or partners.

**Status to step** (`current` is 0-based; `steps.length` means all complete):

| Status | Source | current | error | Description override |
|---|---|---|---|---|
| not_started | - | 0 | no | - |
| own_failed | own | 0 | yes | "Needs a change: upload again or use the form" |
| form_sent | generated | 0 | no | "Fill in the CV form" (admin: "Waiting on the form") |
| own_check | own | 1 | no | "Quick check of your CV" |
| for_review | generated | 1 | no | - |
| revision_requested | generated | 1 | no | "Making your changes" (admin: "Change requested") |
| ready_for_player | generated | 2 | no | - |
| approved | own or generated | 4 | no | own: step 3 description "Not needed" |

- `revision_requested` is not an error: the player did the expected thing and the team is acting (decision 3).
- Pure function, like `onboardingProgress`: exhaustive `switch`, no I/O. `actor: "player" | "admin"` picks the descriptions (decision 4).

**Component:** `CvSteps({ progress, label })` renders `<Card><ProgressSteps label="CV progress" ... /></Card>`. Inside `CvCard`/`CvAdminSummary` (already a card section) render `ProgressSteps` without the extra `Card` (prop `bare`, or call `ProgressSteps` directly).

**Placement (recommended, decision 6):**
- `/cv-review/[id]`: its own `CvSteps` card first, above the CV card, as on `/approvals/[id]`.
- Player `CvCard` and admin `CvAdminSummary`: inside the card, under the heading and badge, because the Assets tab holds other asset cards.

**Alert bug:** move the `error`/`notice` `Alert` in `cv-review-detail.tsx` to directly under the action buttons (memory: alerts below buttons) and scroll it into view with `scrollIntoView({ block: "nearest" })` on set. Included because the new card pushes it further down.

**Tests:** `tests/cv-progress.test.ts`: every status x source x actor gives the table above; `approved` is all complete; no step title or description contains "link"; `own_failed` is the only error. Existing portal tests that pin `CvCard` / `cv-review-detail` markup updated if they break.

**Docs:** `PLAN_STATUS.md` row; portal `package.json` version bump (next free patch after the base branch, 0.3.49 on today's `main`).

## Risks

- **Base branch:** 0075 is built, not deployed; this branch stacks on it. Mitigation: rebase when 0075 changes; release together.
- **Wrong step for an own CV:** the own path skips step 3. Mitigation: "Not needed" on step 3 when approved via own; tested.
- **Promising the link:** step 4 could be read as "partners can see it". Mitigation: wording test forbids "link", "public", "partner".
- **Markup tests:** portal tests pin DS markup (memory). Mitigation: run `pnpm run check`; update snapshots only for the added steps.
- **Mobile width:** four steps on a phone. `ProgressSteps` already handles four for onboarding; check at 375px.

## Todo

- [x] Branch `feat/0085-cv_upload_progress_steps` from the 0075 branch
- [x] `src/lib/cv-progress.ts` with `CV_STEPS`, `cvProgress`
- [x] `tests/cv-progress.test.ts` (write first)
- [x] `src/components/cv-steps.tsx`
- [x] Steps in `CvCard` and `CvAdminSummary`
- [x] `CvSteps` card on `/cv-review/[id]`; move the alert under the buttons and scroll to it
- [x] Portal version bump; `PLAN_STATUS.md`
- [x] `pnpm run check`; Playwright in `tests/`
- [ ] `/fxp-qa` with screenshots per status

## Acceptance

1. A player with no CV opens Assets on `/player`: the CV card shows four steps, step 1 "Add your CV" current, none complete.
2. The player uploads their own CV: step 1 complete, step 2 "Team check" current.
3. An admin fails the check: the player sees step 1 in the error style with "Needs a change", and the steps for the other three are not complete.
4. A player who chose the CV form sees step 1 current with "Fill in the CV form".
5. After the admin moves it to For Review: step 2 current. After the PDF upload: step 3 "Your review" current.
6. The player asks for a change: step 2 current, not in the error style.
7. The player approves: all four steps complete. An own CV the admin approved is also all complete, step 3 reading "Not needed".
8. No step on any CV page mentions a link, a public page or partners.
9. An admin on `/cv-review/[id]` sees a progress card above the CV card, with the same step for that status and admin wording ("Player review").
10. An admin on a player's Assets tab sees the steps in the CV workflow summary, matching `/cv-review/[id]`.
11. On `/cv-review/[id]`, after any action, the success or error message shows directly under the buttons and is on screen without scrolling.
12. The `/cv-review` queue is unchanged. The allowed actions on each status are unchanged.
13. Onboarding pages show their steps as before.
14. At 375px the steps fit with no horizontal scroll.
15. The portal footer shows the bumped version.

## Decisions

Made by the Senior Developer, 10 Nov 2026 (no human question: no env, secrets, security, paid or hard-to-reverse change).

| # | Question | Choice | Reason |
|---|---|---|---|
| 1 | Step list | One shared 4-step list for both paths; own CV marks review "Not needed" | List never changes shape when the player picks a path; fewest steps on a phone; matches onboarding |
| 2 | Pages | Player CV card, admin Assets summary and `/cv-review/[id]` | Every single-player CV page agrees; the queue keeps its badge (one row per player) |
| 3 | Errors | Only `own_failed`, "Needs a change" | `revision_requested` is the normal loop; red there would read as a failure |
| 4 | Labels | Same steps, actor-specific titles and descriptions | Player reads "Your review", admin "Player review"; one pure function, `actor` picks wording |
| 5 | CV link step | No; add it with the link step after 0077 | Steps must not promise a link that is not built |
| 6 | Placement | Own card above on `/cv-review/[id]`, inside the card on Assets | Matches `/approvals/[id]`; keeps the Assets tab compact |
| 7 | Alert bug | Fix here: under the buttons and scrolled into view | New card pushes it further down; follows the alerts-below-buttons rule; small change |

## To confirm

None; all decided.

## As built

Built 10 Nov 2026 on `feat/0085-cv_upload_progress_steps`, branched from `origin/main` (0075 already merged, #25), portal 0.3.49; renumbered 0.3.50 after merging main (#60 took 0.3.49).

- `apps/portal/src/lib/cv-progress.ts`: `CV_STEPS` (player and admin wording) and `cvProgress(status, source, actor)`, a pure exhaustive switch matching the Approach tables. `not_started` with no row passes source `own`; source only matters once approved.
- `apps/portal/src/components/cv-steps.tsx`: `CvSteps({ progress, bare })`; `bare` renders `ProgressSteps` without the `Card`.
- `CvCard` and `CvAdminSummary` (`cv-card.tsx`): bare steps under the heading and badge. `/cv-review/[id]` (`cv-review-detail.tsx`): a `CvSteps` card first, above the CV card.
- Alert fix: the error and notice already render right after the active branch's buttons in the Next step card; they are now wrapped in one block that is scrolled into view (`scrollIntoView({ block: "nearest" })`) whenever a message appears.
- `apps/portal/tests/cv-progress.test.ts`: every status x source x actor, the description overrides, own approved "Not needed", only `own_failed` errors, no "link", "public" or "partner" in any step.
- Wording note: `own_check` uses the plan's single override "Quick check of your CV" for both actors, as the table gives no admin variant.
- No change to `ProgressSteps`, `canMoveCv`, routes, D1, emails, Next Action, the `/cv-review` queue or onboarding.

## Retro

### Round 1 (QA 10 Nov 2026, PR #59: 15/15 pass)

- **Minor: admin pages show player wording "Quick check of your CV" at the own-CV check step.** Root cause: the Approach table gives a single description override for `own_check`, with no admin variant; `cvProgress` applied it to both actors. Why missed: plan gap, not code or tests; the builder followed the table and recorded it in As built, and the tests assert the table as written. Fix (optional, human call): add an admin wording such as "Quick check of the player's CV" in `CV_STEPS` and a test for it.
- **Not a bug: local main DB fails to migrate with "duplicate column sent_at".** Local D1 state on the QA machine (migration already partly applied), unrelated to this plan, which has no D1 change. Reset the local DB if it recurs.

Fix list: no fixes needed (no critical or major bugs).
