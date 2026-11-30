# Plan: CV Upload UX redesign (admin and player)

Status: built, not deployed (portal 0.3.56, 11 Nov 2026).

Fix the UX problems found in the 10 Nov 2026 audit of the whole CV Upload flow (plan 0075, steps from 0085): `/cv-review`, `/cv-review/[id]`, the admin `CvAdminSummary` and the player `CvCard`. Audit screenshots: session scratchpad `cv-audit/` (not committed).
Branch `feat/0087-cv_upload_ux_redesign` from `origin/main`. Size medium. No API contract change, no D1 migration, no GHL write. Portal version: `apps/portal/package.json` on `origin/main` (0.3.51 today) +1 patch at build time; if 0084/0085/0086 merge first, take their number +1.

## Current state

- `src/components/cv-review-detail.tsx` (`/cv-review/[id]`): info card, then a Next step card with Approve / Fail the check and "Open the PDF and do the quick check", shown even when the card says "No PDF yet". History card below.
- `src/lib/cv-progress.ts:34`: `own_check` sets "Quick check of your CV" for both actors. `CvAdminSummary` in `src/components/cv-card.tsx` shows the same.
- `src/lib/cv.ts`: `CV_PLAYER_LABEL.own_check = "Own CV check"`.
- History reads `player_cv_events`; the first upload creates the `player_cvs` row (`created_at`, `file_name`) without an event, so `own_check` shows "No recent activity".
- "Open Player Detail" links to `/players/[id]`; a contact missing from GHL/D1 gets the default unbranded Next 404 (no `not-found.tsx` in `src/app`).
- `src/components/cv-review-page.tsx` at 375px: search squeezed into the tab row; table scrolls sideways with no hint; pager shows three wide pills for one page.
- Fail-the-check `ReasonModal`: guidance only in the placeholder.
- `CvCard` `ready_for_player`: three equal buttons; orphan "Open the PDF you last had" link; `form_sent` iframe has a fixed height on phones; the sample image is a placeholder SVG.
- Dark mode: fine, no change.

## Scope

In: the nine audit items below, design-system additions they need, unit tests, portal tests that pin the changed markup, version bump, `PLAN_STATUS.md`.
Out: the CV link step (0077), GHL writes, new D1 tables or columns, the CV form content, dark mode, the Players area outside the CV flow.

## Decisions

Each question had four options; (R) marks the recommended one. All chosen by the Senior Developer, 10 Nov 2026.

| # | Question | Options | Chosen | Why |
|---|---|---|---|---|
| 1 | Approve with no PDF / unopened PDF | A block: Approve disabled until a PDF exists and the admin has opened it in this session (R); B warn with confirm; C hide Next step until PDF; D no change, copy only | A | The bug is that an unchecked CV can be approved; a disabled button with a reason under it is clear and cheap. "Opened" is client state only (no write). Fail the check stays enabled (it is the right action for "no PDF") |
| 2 | Audience-wrong own_check wording | A pass actor into the override: player "Quick check of your CV", admin "Check the player's PDF" (R); B neutral "Quick check"; C separate admin step list; D admin summary only | A | One-line fix in the existing actor-aware function; covers the admin summary too |
| 3 | Open Player Detail for a missing contact | A branded `not-found.tsx` (app and `(app)` group) using DS components, and keep the link (R); B hide the link when no D1 row; C both; D link to GHL instead | A (was C; changed in council round 1) | Branded 404 fixes every missing page. The link always shows: Player Detail falls back to live GHL, so a contact with no `player_contacts` row can still open; a truly missing contact gets the branded 404 |
| 4 | Mobile queue table | A card list under 640px, table above (R); B scroll hint/shadow; C fewer columns; D keep as is | A | A sideways table is the main mobile pain; the queue has few columns, so a card list is simple. Build the responsive list in the DS (`ResponsiveTable` or a `DataList` variant), not the app |
| 4b | Search and pager at 375px | A search on its own row under the tabs, pager hidden when one page, compact pager on mobile (R); B search in a sheet; C drop search on mobile; D no change | A | Smallest change that removes the squeeze and the empty pager |
| 5 | Empty history in own_check | A derive a "First upload" entry from `player_cvs.created_at` when the CV has no events at all (R); B insert an upload event from now on (data write, no schema change); C both (backfill needs a data write); D change empty copy only | A | No write, no migration, shows the truth for every existing row. The entry carries no file name: `file_name` is the current file, which may not be the first one. B can follow later if real events are needed |
| 6 | Fail-the-check guidance | A visible helper text and 2-3 quick reason chips that fill the textarea (R); B helper text only; C fixed reason list; D no change | A | Placeholder vanishes on typing; chips speed the common cases and stay editable |
| 7 | Detail order and density | A move Next step above the info card on all widths, cut padding (R); B merge Next step into the CV card; C sticky action bar on mobile; D two columns desktop only | A | Puts the action on screen one on mobile; merging cards is a larger rewrite for little gain. The action Alert goes below the triggering button (AGENTS.md) |
| 8 | Player badge "Own CV check" | A "We're checking your CV" (R); B "Checking"; C "Uploaded"; D keep | A | Plain words, says who acts, matches the "With the team" style |
| 9a | Three equal buttons in ready_for_player | A primary Approve, secondary Request changes, Open PDF as link-style button above them (R); B all secondary; C split menu; D order only | A | One clear primary action; viewing the PDF comes first in reading order |
| 9b | Orphan "Open the PDF you last had" link | A fold into the PDF row as "Previous version" with an icon (R); B remove; C move into History; D keep | A | Keeps the feature, gives it context |
| 9c | form_sent iframe on phones | A responsive height (`min(80vh, …)`) plus an "Open the form in a new tab" button (R); B link only on mobile; C full-screen modal; D keep | A | Works on every width with no new screens; the button is the escape hatch |
| 9d | Sample image placeholder | A replace with a real anonymised sample CV image from the CV form template (R); B remove the image; C DS illustration; D keep | B until an approved sample exists | A real sample needs owner-supplied art; removing a fake placeholder is better than shipping it. Note for the owner (not blocking) |

## Needs owner

None. No env, secrets, security, paid service or hard-to-reverse change: no migration, no D1 writes beyond the existing ones, no GHL write. Non-blocking: supply an approved sample CV image if wanted (9d).

## Todo

1. Branch from `origin/main`; bump portal version.
2. `cv-progress.ts` actor wording (2); `CV_PLAYER_LABEL.own_check` (8); unit tests.
3. `cv-review-detail.tsx`: Next step first, padding, Approve gate and reason, Alert under button (1, 7); derived "First upload" history entry (5, server read in `src/server/cv.ts`); Open Player Detail link always shown (3).
4. `src/app/not-found.tsx` and `(app)/not-found.tsx` from DS components, Phosphor via `<Icon>` (3).
5. `ReasonModal` helper text and chips (6); reusable chip in DS if missing.
6. `cv-review-page.tsx`: mobile card list via DS, search row, pager (4, 4b).
7. `CvCard`: button hierarchy, previous-PDF row, iframe, remove sample image (9).
8. Update portal tests that pin DS markup; `pnpm run check`; `/fxp-qa` at 375px and desktop, light and dark.

## Acceptance

1. `own_check` with no `file_key`: Approve is disabled and the text under it says why; Fail the check works. With a PDF, Approve is disabled until Open PDF is clicked, then enabled. The API is unchanged (no server rule added).
2. `cvProgress("own_check", "own", "admin")` step 2 description is "Check the player's PDF"; player keeps "Quick check of your CV"; `CvAdminSummary` shows the admin text. Unit test covers both.
3. `/players/<unknown id>` renders the branded not-found page with the portal shell and a link back; on `/cv-review/[id]` the Open Player Detail link is always shown (Player Detail falls back to live GHL; a truly missing contact gets the branded 404).
4. At 375px `/cv-review` has no horizontal page scroll, rows show as cards, search sits on its own row, and the pager is hidden when there is one page; at 1280px the table is unchanged.
5. An own CV with a file and no events at all shows one history entry "First upload" dated `created_at`; no row is written to D1 by viewing.
6. The Fail-the-check modal shows visible helper text; clicking a chip fills the textarea and it stays editable; submit still needs a non-empty reason.
7. On `/cv-review/[id]` at 375x812 the Next step card's primary button is visible without scrolling; the result Alert renders below the button that triggered it.
8. The player badge for `own_check` reads "We're checking your CV".
9. `ready_for_player`: exactly one primary button (Approve); "Previous version" appears in the PDF row only when an earlier file exists; `form_sent` iframe fits at 375px with an open-in-new-tab button; no placeholder sample image renders.
10. Icons only through DS `<Icon>` (Phosphor); new reusable pieces live in `@fxp/design-system`; `pnpm run check` passes; dark mode screenshots show no regression.

## As built

10 Nov 2026, branch `feat/0087-cv_upload_ux_redesign`, portal **0.3.54**. Version note: not `origin/main` + 1 (0.3.52), because tags `v0.3.52-staging` and `v0.3.53-staging` already exist from the 0085/0086 branches; 0.3.54 is the next free number.

| # | What was built |
|---|---|
| 1 | `cv-review-detail.tsx`: in `own_check` an **Open PDF** button (primary until clicked) and Approve gated by `cvApproveBlock(hasFile, opened)`. Approve is disabled with the reason under the buttons (`aria-describedby`); opening the PDF from the button or the PDF row (click or middle click) unlocks it; the opened state is kept in `sessionStorage` per contact and `updatedAt`. Client state only, the API and `canMoveCv` are unchanged. Fail the check only waits on `busy`. With no PDF the copy says to fail the check |
| 2 | `cvProgress` own_check: player "Quick check of your CV", admin "Check the player's PDF" (also on `CvAdminSummary`) |
| 3 | DS `NotFoundPanel` (centre-circle mark, Phosphor `map` icon via `<Icon>`, one link back). `src/app/not-found.tsx` (in `PublicLayout`, for unmatched addresses) and `src/app/(app)/not-found.tsx` (inside the portal shell, generic copy, for `notFound()` such as `/players/<unknown id>`). Open Player Detail is always shown on `/cv-review/[id]`; no `player_contacts` read |
| 4, 4b | DS `RecordDataTable` `stackOnMobile`: a card list (header/value pairs, first column as title) replaces the table under 640px, search gets its own full-width row; the pager is left out when there is one page (all tables), and is compact on phones. `/cv-review` passes `stackOnMobile` |
| 5 | `cvNeedsUploadEntry(row, eventCount)` in `src/server/cv.ts`: an own CV with a file and no events at all gets one derived entry, "First upload" at `player_cvs.created_at`. Read only. Today's first upload writes an event, so this shows for older rows only |
| 6 | DS `SuggestionChips`; `ReasonModal` takes `help` (visible guidance between the label and the field, 13px via `.ds-reason-help`) and `suggestions` (chips fill the note, focus it, stay editable). Three reasons in `CV_FAIL_REASONS`. `TextareaField` takes a `ref` and its counter follows a controlled value |
| 7 | Next step card first, then CV, then History; tighter card padding and gaps (`cv-review--action-first`). Result alerts stay under the action buttons |
| 8 | `CV_PLAYER_LABEL.own_check` = "We're checking your CV" (admin label unchanged) |
| 9a | `ready_for_player`: "Open my CV" as a secondary link-button above, then Approve (only primary) and Ask for a change (secondary). The existing label "Ask for a change" was kept, not renamed to "Request changes" |
| 9b | The orphan link is now a `PDF` row: "Previous version" in `own_failed` / `revision_requested`, "The CV you uploaded" in `own_check` (it is not a previous version there), only when a file exists |
| 9c | DS `.ds-embedded-frame` height `min(80vh, 960px)`, min height `min(520px, 70vh)`; the new-tab link is a secondary button |
| 9d | Sample image and `public/cv-sample-placeholder.svg` removed; the copy says what the PDF needs instead. Owner may supply an approved sample later |

Tests: `apps/portal/tests/cv-ux.test.ts` (one test per acceptance item; layout at 375px and dark mode are left to `/fxp-qa`), updated `player-detail-ui.test.ts`, DS `data-table-toolbar.test.tsx`. Not done here: the browser QA (`/fxp-qa` at 375px and 1280px, light and dark).

## Retro

### Council round 1 (Opus 7/10), fixes applied

1. Open Player Detail always shows; the `hasContact` read is gone (decision 3 now A).
2. Chips replace the note only when it is empty or still a chip's text; otherwise they append on a new line (DS `applySuggestion`).
3. `SuggestionChips` take `{ label, text }`: "Not a CV", "Blurry or cut off", "Details missing" fill the full sentence.
4. `.cv-card__open` link-buttons use `justify-self:start` (full width under 560px stays).
5. Approve also unlocks on a middle click (`onAuxClick`); the opened state is kept in `sessionStorage` per contact and file name (try/catch, works without storage).
6. No-PDF case says "Fail the check to ask … upload" once (the hint only).
7. Locked Approve uses `aria-disabled` and a guarded click, so it stays focusable and its reason is announced.
8. The derived history entry shows only when there are no events at all, as "First upload" (no file name).
9. Card mode: loading is `role="status"`, an error shows Try again with `onRetry`.
10. `(app)/not-found.tsx` uses the generic copy.
12. No `aria-pressed` on fill chips.

### Council round 2 (Opus 8/10), fixes applied

1. Acceptance 3 and 5, Decisions 3 and 5, the Todo and As built rows now match the code; `CvReview` JSDoc names `firstUpload`.
2. "Open my CV" is a secondary button.
3. The opened-PDF memory is keyed by contact and `updatedAt` (a new upload changes it), not the file name.
4. `onAuxClick` unlocks only for the middle button (`button === 1`), in both places.
5. Fail modal help uses the DS modifier `.ds-reason-help` (13px, above the field), not the 11px `.field-help`.
6. The no-sample-image test checks the source and that `public/cv-sample-placeholder.svg` is gone.
7. DS README: card mode has no selection or sorting.
9. `cvNeedsUploadEntry` takes the event count.
Visual: the not-found halfway line uses `--muted` in dark mode so it shows; the CV form frame is at most 70svh at 560px and below so the new-tab button stays reachable.


### Council round 3 (Opus 8.5/10), fixes applied

1. Phone pager buttons `flex:0 1 36px; min-width:30px`, so `1 … 4 5 6 … N` fits at 375px.
2. With no PDF, Fail the check is the primary button.
3. The Open PDF button carries the external-link icon.
4. Under 560px `.cv-card__open` stretches to full width (one 560px block in `globals.css` now).
5. An empty `.ds-table-tools` is hidden (`:empty`).
6. `cvNeedsUploadEntry` checks `file_key`, like `hasFile`.
7. The queue's Open PDF link marks the same opened key (`src/lib/cv-opened.ts`, contact + `updatedAt`), so Approve is unlocked on the detail page. The stored state is still read in `useEffect`, not a lazy initializer: the server renders "not opened", so reading storage in the first render would not match it on hydration. A brief locked frame on load is the cost.
8. Both not-found pages set `metadata.title` ("Page not found · FutXPerform Portal").
9. Test: `TextareaField` counter shows 3/10 for `value="abc"`.
10. Nits: `setTyped`; `OpenLink` has no unused `clear` variant; shared `openPdfProps` for both PDF links and the queue link.

### Council round 4 (Opus 8.5, Sol 8.8) and staging QA, fixes applied (portal 0.3.55)

1. Sol P2: Approve stayed unlocked when a new PDF arrived without a remount. The opened state is now the key it was opened under (`openedFor`); Approve is eligible only when it equals the current key (contact + `updatedAt`), via `cvOpenedFor`. Regression test with a changed `updatedAt`.
2. QA bug (acceptance 3): `/players/<missing id>` kept the generic title, because Next 16 reads `metadata` only from the root `not-found.tsx`. The nested export is removed; `/players/[id]` and `/cv-review/[id]` set "Page not found · FutXPerform Portal" in `generateMetadata` when the record is missing (`src/lib/not-found.ts`). The record read is wrapped in React `cache`, so page and title share one read; a GHL failure keeps the normal title and the page's error.
3. Fail modal order: help, then the chips, then the note (so the "Or write your own note" placeholder reads after the chips).
4. The derived "First upload" history entry has a neutral tone.
5. Portal 0.3.55.

Staging e2e failures in the QA comment (20-dashboard x4, 40-submit, 50-admin x2): not caused by this PR. They cover the dashboard subtitle and table headers, the closer back link, `/closers/onboarding`, the registration Awaiting payment flow and the sidebar order; this PR touches none of those routes or components (its shared change to `RecordDataTable` only adds the opt-in card mode, hides a one-page pager and hides an empty tools box, and does not change header text). No fix made here.

### Final QA (local player-side QA on f94ad81), fixes applied (portal 0.3.56)

1. Acceptance 4b failed locally: a one-row `/cv-review` still showed "Page 1 of 1" and "Rows per page". Cause: round 1 only hid the page-number buttons (`ds-table-pagination`); the footer's page label and size choice were always rendered, which QA reads as pagination controls (the staging re-check counted only the buttons). Fix in `RecordDataTable`: with one page, no "Page 1 of 1"; the rows-per-page choice is left out while every record fits the smallest page size (kept while loading, or when a larger chosen size could go back down). Regression test in the design system.
2. Sol P2: if the PDF key changes while the Approve confirmation is open, the dialog closes (effect on `approveBlock`), is not rendered while blocked, and `onConfirm` checks `approveBlock` first. Regression test.
3. Portal 0.3.56.
