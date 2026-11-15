# Plan: Video card modal redesign

Status: built, not deployed (portal 0.3.90).

Issue #95. The Video Highlights card modal is too busy. The header shows the column name and a status badge, which often say the same thing. Activity sits in a second pane. Links and footage are mixed in a list.
Target: one status in the header, one column, media as thumbnails that open a preview on top, and a fixed-height activity list (newest first) under the details.

## Current state

- `apps/portal/src/components/video-card-modal.tsx`:
  - `VideoCardModal`: `Modal size="2xl"`, eyebrow = `Icon board` + `columnTitle` + `StatusBadge(VIDEO_STATUS_LABEL)`; `aside={<VideoActivityPane/>}` (two panes, plan 0089).
  - `VideoDetail`: sections Details, Links (`FootageStrip` photos/clips + final `MediaThumbnail` when uploaded, plus `<ul>` of `OpenLink` for an external final and CapCut), Actions (`videoActions`, 0089 per-step forms).
  - `VideoActivityPane`, `useVideoActivity`: fetch `/api/videos/[id]/activity`, render `ActivityTable`.
- `apps/portal/src/components/player-video-board.tsx`: `PlayerVideoModal` eyebrow = column + badge, badge hidden by `showsStatusBadge` when the text equals the column (plan 0096). No activity pane.
- `apps/portal/src/components/video-boards.tsx`: opens `VideoCardModal` with `columnTitle`.
- DS `apps/shared/design-system/src/components/`:
  - `modal.tsx`: `eyebrow`, `aside`, `asideLabel` (two panes, stacks under 760px).
  - `activity-table.tsx`: `ActivityTable({ rows, label, emptyText, className })`, no height limit.
  - `media-thumbnail.tsx`: `MediaThumbnail` (photo, clip, link; link tile shows provider icon + host), `MediaPreview` (nested `Modal`; link gives "Open link", never embedded), `MediaStrip`.
- `GET /api/videos/[id]/activity` -> `listVideoActivity` in `src/server/videos.ts`: already `ORDER BY created_at DESC, rowid DESC` (newest first). Its only consumer is `useVideoActivity`.
- Tests: `apps/portal/tests/video-boards-ui.test.ts`, `player-video-ui.test.ts` (render `VideoDetail`, `VideoActivityPane`, player modal markup).

## Scope

In: header status, single-column layout, Media section with thumbnails, fixed-height scrolling activity, admin/editor and player modals, README Video line, PLAN_STATUS, portal 0.3.89 -> 0.3.90.
Out: auto-refresh (#105); statuses and actions; embedding external links; new media types; mobile redesign beyond stacking; migration; API change (order already correct).

## Approach

Design direction (frontend-design pass, inside the DS dark theme): quiet, disciplined, one signature.
- Signature: the Media section as a contact sheet. Photos square, clips and final 16:9, links as neutral tiles with provider icon and host, all the same row height in one `MediaStrip`. The thumbnails are what the person comes for, so they get the space. Everything else stays plain.
- Order encodes the job: what it is (Details), what it has (Media), what to do (Actions), what happened (Activity). No numbering; the sections are not a sequence.
- Tokens: existing DS colors, type and `ModalSection` headers only; no new palette or font. Activity on the DS tinted surface (as the old aside) so it reads as a log, not a form.
- Motion: none new. DS modal open is enough; the nested preview uses the DS modal.

Header
- `VideoCardModal` eyebrow: only `StatusBadge` with `VIDEO_STATUS_LABEL[status]` (Q1). Drop the board icon and column name. This also removes the repeated "Revision" (Q2).
- `PlayerVideoModal`: same rule, badge always, no column name (Q3). `showsStatusBadge` becomes unused; remove it and its test.
- `columnTitle` prop on `VideoCardModal` removed; `video-boards.tsx` updated.

Body (single column, Q6)
- `VideoCardModal` stops passing `aside`. Children: `VideoDetail` sections Details, Media, Actions, then `VideoActivityPane`.
- Rename section "Links" to "Media", icon `film` (add to DS icon map if missing).
- Media tiles, in this order: photos, clips (`FootageStrip` / `ClipItem` as now), final video (uploaded: `kind="clip"`; external: `kind="link"`, title "Final video"), CapCut (external: `kind="link"`, title "CapCut"; uploaded zip: keep the "Download CapCut project" link, a zip has no preview). Q4.
- `OpenLink` stays for CV and "Open player".
- Empty state: "No photos, clips or video yet."
- DS `Modal`: keep `aside` support unchanged (other modals use it).

Activity
- DS `ActivityTable`: new optional prop `maxHeight?: number`. When set, the list wrapper gets `max-height` and `overflow-y: auto`, `tabIndex=0` and the `label` as accessible name, so keyboard users can scroll it. Default unset (no change for other users).
- `VideoActivityPane` passes `maxHeight={320}` (Q5). Order: API already newest first; no reverse in client or API. Add a test that pins newest-first order on render.

Tests
- `video-boards-ui.test.ts`: header has badge, no column name; no `modal__aside`; section order Details, Media, Actions, Activity; external final and CapCut render as link tiles (`data-media-kind="link"`), not `<a>`; uploaded zip still a download link; 0089 per-step forms unchanged.
- `player-video-ui.test.ts`: badge present in player_review, no column name; 0096 revision form unchanged.
- DS: `ActivityTable` with `maxHeight` renders scroll wrapper; without it, markup unchanged. Rebuild DS (tsbuildinfo gotcha) before portal tests.

Docs: `apps/portal/README.md` Video line (modal: status, details, media thumbnails, actions, recent activity). `PLAN_STATUS.md`. Portal version 0.3.90.

## Risks

- Portal tests pin DS markup; stale DS build hides changes. Mitigation: delete DS tsbuildinfo / rebuild before `pnpm run check`.
- Long modal on small screens. Mitigation: activity capped at 320px; modal body scrolls as one.
- Nested preview modal focus/Escape closing both. Mitigation: `MediaPreview` already nests on `Modal`; QA checks Escape closes only the preview.
- Dropping the column name loses context if a status label is not unique per column. Mitigation: each video column maps to one status today; check `VIDEO_STATUS_LABEL` against the column titles.

## Todo

- [x] DS: `ActivityTable` `maxHeight`; `film` icon if missing; DS test.
- [x] `VideoCardModal`: badge-only eyebrow, no `aside`, single column; remove `columnTitle`; update `video-boards.tsx`.
- [x] `VideoDetail`: "Media" section with link tiles for external final and CapCut; empty text.
- [x] `VideoActivityPane`: `maxHeight={320}`.
- [x] `PlayerVideoModal`: badge-only eyebrow; remove `showsStatusBadge`.
- [x] Tests in `video-boards-ui.test.ts`, `player-video-ui.test.ts`.
- [x] README, PLAN_STATUS, portal 0.3.90; `pnpm run check`.

## Acceptance

1. Admin opens any video card: the header shows the title and one status badge; the column name is not shown.
2. A card in the Revision column shows "Revision" once in the header (not twice).
3. The modal is one column: Details, Media, Actions, Activity, top to bottom. No right-hand pane.
4. Media shows photos, clips and the final video as thumbnails. Clicking one opens a preview on top of the card modal; Escape or Close returns to the card, still open.
5. An external final video or CapCut link shows as a tile with the host name (for example drive.google.com). Its preview shows an "Open link" button that opens a new tab; nothing is embedded.
6. An uploaded CapCut zip still shows "Download CapCut project" and downloads.
7. A video with no media shows "No photos, clips or video yet."
8. Activity lists newest first. With many entries the list stays about 320px tall and scrolls inside itself; the rest of the modal does not grow.
9. Activity can be scrolled with the keyboard after tabbing to it.
10. Editor sees the same layout; the per-step action forms (assign, start, final upload, CapCut, final check, missing files) work as before, each notice under its button.
11. Player opens the card: one status badge, no column name, including in "Ready for your review"; the revision form with add clips (plan 0096) works as before.
12. Under 760px the sections stack and the modal scrolls; nothing overlaps.
13. Other DS modals that use `aside` (for example edit modals with a changes list) look unchanged.

## To confirm

None; all decided.

## Decisions

Issue #95 re-read (gh `--json` works; plain view printed nothing). Issue text: one status in header ("Records, Done" becomes "Done"), activity at bottom, fixed height, scrolls, newest first; photos, clips and final video as thumbnails, click opens a preview modal on top. Plan scope and acceptance match; no change.

| # | Question | Choice | Reason |
|---|----------|--------|--------|
| 1 | Header status | Badge only, drop column name | Issue example ("Records, Done" to "Done") keeps the status; one rule, no conditional. |
| 2 | Repeated "Revision" | Fold in via badge-only header | Same fix as Q1; no extra code. |
| 3 | Player modal header | Same rule, badge only | One rule across modals; removes the 0096 special case. |
| 4 | External links | Link tiles with host, preview with "Open link" | Reuses DS `MediaThumbnail`/`MediaPreview`; matches "media as thumbnails"; nothing embedded. |
| 5 | Activity order and height | API order (newest first), 320px scroll | API already correct; 320px shows several rows without a long modal. |
| 6 | Layout | Single column Details, Media, Actions, Activity; keep DS aside | Issue puts activity at the bottom; other modals still use aside. |

## As built

- DS `ActivityTable` takes `maxHeight`: the table sits in `.ds-activity-scroll` (`role="region"`, `aria-label` = `label`, `tabIndex=0`, inline `max-height` and `overflow-y:auto`), on the tinted surface with a sticky header and a focus ring. Without it the markup is unchanged. `film` icon already existed.
- `VideoCardModal`: eyebrow is the `StatusBadge` only; no `aside`; `VideoActivityPane` (320px) follows `VideoDetail`. `columnTitle` removed from the modal and from `renderCard` in `video-boards.tsx`.
- `VideoDetail`: section "Media" (`film`), one `MediaStrip` with photos, clips, final (uploaded `clip`, external `link`) and external CapCut (`link`); uploaded CapCut zip stays a download link; empty text "No photos, clips or video yet." `FootageStrip` stays for the player modal.
- `PlayerVideoModal`: badge only; `showsStatusBadge` and its test removed. Unused `.video-modal__list` and `.video-detail__links` CSS removed.
- Tests: DS `activity-table.test.tsx` (scroll region, unchanged default); `video-boards-ui.test.ts` (Media order, link tiles, no `aside`, badge-only header, 320px region, empty text, zip); `player-video-ui.test.ts` (link tiles, badge-only header).
- Fix round 1: final and CapCut tiles pass only `label`; the visible caption goes in as children (`ds-media__title` span), so the name and preview title read "Final video" / "CapCut" once. DS unchanged. Test in `video-boards-ui.test.ts` asserts the exact name and caption for an external and an uploaded final.

## Retro

### Round 1 (QA 15 Nov 2026: 13/13 pass, 1 cosmetic bug)

- **Bug 1: preview title "Final video: Final video"** (cosmetic, criterion 5). Root cause: `video-card-modal.tsx` passes the final tile `label="Final video"` and `title="Final video"`; DS `MediaThumbnail` builds the aria-label and preview title as `${label}: ${title}`, so the text repeats. Clips are fine because their title is the clip name. Why missed: the plan did not say what the final tile's title is, and the tests check tile order and kind, not the composed accessible name or preview title.
- **Fix list:**
  1. Final video tile: aria-label and preview title read "Final video" once (external link and uploaded file). Keep a visible "Final video" caption under the tile (pass the caption so it does not join the label, or set only `label`). Add a test that asserts the final tile's accessible name is exactly "Final video".
- **Minor (owner):** none.
- **Deviations:** none; the fix stays inside the plan.
