# Plan: CV Upload tab and Video Highlights board on the player's Home

Status: built, QA round 1 passed locally, not deployed (12 Nov 2026, portal 0.3.75, branch `feat/0091-player_cv_tab_video_board`). Retro: no fixes needed; two minor/cosmetic bugs for the human.

Give the player's own Home (`/player`) a CV Upload tab and a Video Highlights tab whose video shows as a read-only kanban board, so the player sees where their CV and video stand without scrolling one long Assets tab.
Why: the owner's request ("Add CV Upload tab, and Video Highlights kanban board on player portal").
Branch `feat/0091-player_cv_tab_video_board`, from `origin/main` (portal 0.3.74). Size medium. No migration, no new route, no GHL write, no new status or move. QA: `/fxp-qa`, screenshots (fewer than 8 pages).

## Current state

- `/player` (`apps/portal/src/app/(app)/player/page.tsx`) renders `<PlayerDetail audience="player">` from `getOwnPlayerDetail` on the session's account; nothing from the URL but `?tab=`.
- Tabs: `DETAIL_TABS` and `PLAYER_DETAIL_TABS = overview, intake, assets, activity` (`apps/portal/src/lib/player-detail.ts:20-31`). `detailTab()` turns an unknown or not-allowed `?tab=` into Overview. `PlayerDetail` keeps the tab in `?tab=` with `pushState` (`components/player-detail.tsx:229`).
- Player's Assets tab (`Assets`, `components/player-detail.tsx:162`): `CvCard` (plan 0075/0085/0087, `components/cv-card.tsx`), then link rows Highlight video and Transfermarkt, then `PlayerVideoCard` (plan 0076 PR B, `components/player-video-card.tsx`). Admin Assets has CV link row, `CvAdminSummary`, the read-only "Video workflow" rows.
- `PlayerVideoCard` loads `GET /api/player/video` through `useBoard` and shows `BoardState` while loading or failed (`components/video-boards.tsx`). States (`PlayerVideoCardData`, `lib/video.ts`): `not_ready`, `form`, `complete` (GHL link, no portal video), `video`. `VideoStatusCard` holds the status badge, final link, revision count, missing-files alert, `SubmissionForm` (in `uploaded`/`files_missing`), and in `player_review` `ApproveButton` + `RevisionForm` (`POST /api/player/video/decision`). Notices sit under their button (`Notice`).
- A player has **at most one portal video, ever**: `submitPlayerVideo` refuses when a done video exists or GHL has a video link; `idx_player_videos_one_open` (`migrations/0020_player_videos.sql`). So the player's board always holds 0 or 1 card; there is no history of past videos to show, and none is lost.
- `PlayerVideo` (server-shaped, `readPlayerVideo` in `server/videos.ts`): status, label, clip note, missing-files note (only in `files_missing`), revisions left, photos, clips, final link (only when `finalLinkVisible`). No ID, editor, CapCut link or staff note.
- Player labels: `PLAYER_VIDEO_LABEL` (`lib/video.ts`): Uploaded, In review, Files missing, Editing (ready_for_editing, editing, final_review), Ready for your review, Editing your changes, Done. `ADMIN_COLUMNS`/`EDITOR_COLUMNS` are staff steps; not reusable.
- Boards (plan 0089): `VideoBoard` in `video-boards.tsx` on DS `KanbanBoard` (`apps/shared/design-system/src/components/kanban.tsx`): without `onMove` cards stay put; `TaskCardData.onOpen` makes the card open a view; `fill`, `pannable` opt-in. Card modal: `VideoCardModal` (`components/video-card-modal.tsx`) on the two-pane `Modal` (`aside`, `eyebrow`, `ModalSection`), `ActivityTable`. `listVideoActivity` refuses players (404) and stays staff-only.
- Next Action (`playerNextAction`): CV items target `tab: "assets"`; "Highlight video missing" has no button and says "Send your footage on the Assets tab."
- Old addresses: the two CV emails link `/player?tab=assets` (`cvAssetsLink`, `lib/cv-mail.ts:8`); emails already sent keep that link.
- Tests pinning this: portal `tests/player-detail-ui.test.ts`, `tests/player-detail-player.test.ts`, `tests/player-detail.test.ts` (tabs, `playerNextAction`), `tests/player-video-ui.test.ts` (`PlayerVideoCardView` markup), `tests/player-video-api.test.ts`, `tests/player-cv-api.test.ts`, `tests/cv-ux.test.ts`; `tests/players-menu.test.ts` (nav).

## Scope

In:
- Player audience only: two new tabs on `/player`, CV Upload (holding `CvCard` unchanged) and Video Highlights (a read-only board of the player's video, plus the existing submit, approve and revision controls).
- What is left of the player's Assets tab, and where Next Action and old `?tab=assets` links land (question 3).
- Player board columns from `PLAYER_VIDEO_LABEL`; card opens a modal (question 4).
- Tests, portal README section on the player Home, plan 0073/0076 cross-reference note, `PLAN_STATUS.md`, portal version 0.3.75.

Out:
- Admin Player Detail (`/players/<id>`) and its tabs; staff boards `/video`, `/video/editing`.
- New routes, schema, statuses, moves; any change to `nextStatus`, API bodies or what `PlayerVideo` carries.
- A player activity history in the video modal (`listVideoActivity` stays staff-only); more than one video per player.
- Dragging cards by the player. GHL writes, `vh_*` tags, mail changes beyond the CV email link (question 3).
- Merge and production release.

## Approach

Follows the Decisions below (the recommended option of every question).

**1. Tabs** (`lib/player-detail.ts`)
- Add `{ value: "cv", label: "CV Upload" }` and `{ value: "video", label: "Video Highlights" }` to `DETAIL_TABS`; `PLAYER_DETAIL_TABS = overview, intake, cv, video, activity` (question 1, 2). Admin `detailTabs("admin")` unchanged: filter out `cv`/`video` for admins, so `/players/<id>?tab=cv` falls to Overview.
- `detailTab(value, "player")`: `assets` maps to `cv` (old CV emails, bookmarks; question 3). Done in `detailTab` so the server-rendered first paint and the tab bar agree; the URL is left as is (no redirect).
- `playerNextAction`: CV items `tab: "cv"` with label "Open CV Upload"; "Highlight video missing" gets `{ label: "Open Video Highlights", tab: "video" }` and the description "Send your footage on the Video Highlights tab."; a video in `files_missing` or `player_review` stays as today (no new Next Action rules).
- `cvAssetsLink` points to `/player?tab=cv` for new emails (`lib/cv-mail.ts`; rename to `cvTabLink`).

**2. Panels** (`components/player-detail.tsx`)
- `tab === "cv"`: `<section aria-labelledby>` with a sr-only `h2` "CV Upload" and `<CvCard cv oldLink onChanged>` as it is today. `cv-card.tsx` does not change.
- `tab === "video"`: `<PlayerVideoBoard />` (below).
- Player Assets goes away; the Highlight video and Transfermarkt rows move to the end of Player Information on the Overview, player audience only (same `player-link` markup, "Not recorded" when empty). Admin Overview and Assets unchanged.

**3. Player board** (`lib/video.ts`, new `components/player-video-board.tsx`; `player-video-card.tsx` keeps its forms)
- `PLAYER_COLUMNS: readonly BoardColumn[]` in flow order (question 4): In review (`uploaded`, `admin_review`), Files missing (`files_missing`), Editing (`ready_for_editing`, `editing`, `final_review`), Ready for your review (`player_review`), Editing your changes (`revision`), Done (`done`). Titles come from `PLAYER_VIDEO_LABEL` so the board and the badge never disagree; test that every `VideoStatus` sits in exactly one column. Tones: warning column (Files missing, Ready for your review) `4`, Done `3`, others `1`/`2`.
- `playerBoardColumns(card: PlayerVideoCardData): KanbanColumnData[]` (pure, tested): `video` puts one card in its status's column; `complete` (GHL link, no portal video) puts one card in Done; `form` and `not_ready` give empty columns. Card face: title "Your highlight video", status tag from `PLAYER_VIDEO_LABEL`, label "Revision n of 3" from `revisionLabel(MAX_REVISIONS - revisionsLeft)` when any. No editor, due date or ID on the card; the card `id` is a fixed client key (`"own-video"`), never the D1 ID (the player never receives it).
- `PlayerVideoBoardView({ card, onChanged })` (no fetching, for markup tests): above the board, the intro line and CV line from today's card, and in `form` state a "Send your footage" `Button` (icon via `<Icon>`) that opens the submit modal; `not_ready` shows today's "being set up" text and no button. `KanbanBoard` with no `onMove` (read-only, no handle), `label="Your video"`, `emptyText` "Nothing here.", not `fill` (the board sits inside the tab card), `pannable` on.
- Card `onOpen` opens `PlayerVideoModal` on DS `Modal` (one pane, size `lg`, `eyebrow` = column name + `StatusBadge`): status text, missing-files `Alert`, final link (only what the server sent), revision count, the links list or `SubmissionForm` when `PLAYER_EDITABLE`, and in `player_review` `ApproveButton` + `RevisionForm` or the no-revisions-left text with `support`. These are today's components moved from `VideoStatusCard`, not rewritten. Notices stay under their button inside the modal. After a successful action `onChanged` reloads `GET /api/player/video`; the modal follows the card to its new column (same rule as `VideoBoard`: close if the card left), and the focus goes back to the card's title button.
- `PlayerVideoBoard()` loads with `useBoard` and `BoardState`, as `PlayerVideoCard` does now. `PlayerVideoCard`/`PlayerVideoCardView` are removed once nothing uses them (tests move to the board view).
- Styles: reuse `video-player-card` / `video-card__*` classes; any new rule in `globals.css` next to the plan 0076 block. Phosphor only via `<Icon>`; no new DS component expected.

**4. Data and access**
- Unchanged: `GET/POST /api/player/video`, `POST /api/player/video/decision`, `/api/player/cv/*`, `withOwnVideo` (record from the session). No new field reaches the browser; `toPlayerView` unchanged.

**5. Tests**
- `player-detail.test.ts`: player tabs list and order; `detailTab("assets","player") === "cv"`; admin cannot select `cv`/`video`; `playerNextAction` targets.
- `player-detail-ui.test.ts` / `player-detail-player.test.ts`: player tab bar, CV Upload panel renders the CV card, Overview link rows for the player only, admin view unchanged.
- `player-video-ui.test.ts`: board markup per state (`form`, `not_ready`, `complete`, each `video` status), no drag handle, card face has no editor or ID, modal contents per status, final link absent before `player_review`.
- `video.test.ts`: `PLAYER_COLUMNS` covers every status once. `player-video-api.test.ts`, `player-cv-api.test.ts`: unchanged, must stay green. `cv-ux.test.ts`/cv mail test: new link.
- `pnpm run check` at the root.

**6. Docs**: portal README (player Home tabs), `PLAN_STATUS.md`, an "As built" section here; version `apps/portal/package.json` 0.3.75.

## Risks

- Old `?tab=assets` links in sent CV emails: mapped to `cv` in `detailTab`, tested.
- A one-card board looks empty: columns show the whole path, so the card's place is the progress; the "Send your footage" button sits above the board in the empty state.
- Moving forms into a modal loses typed text on close: the form state lives in the modal; closing asks nothing (same as 0089). Note in QA.
- Leaking staff data: card and modal read only `PlayerVideo`; tests assert no editor, CapCut, ID.
- Version clash with PR #78 (`feat/welcome-pdf-greeting`) if it also takes 0.3.75: whichever merges second bumps again.
- `KanbanBoard` without `onMove` but with `onOpen`: covered by the DS since 0089; the kanban interaction test already has an `onOpen` case.

## Todo

- [x] `lib/video.ts`: `PLAYER_COLUMNS`, `playerBoardColumns`; tests.
- [x] `lib/player-detail.ts`: tabs, `detailTab` mapping, `playerNextAction` targets; tests.
- [x] `lib/cv-mail.ts`: link to `?tab=cv`; test.
- [x] `components/player-video-board.tsx`: view, modal, loader; move forms from `player-video-card.tsx`; remove the old card.
- [x] `components/player-detail.tsx`: CV Upload and Video Highlights panels; player Overview link rows; drop player Assets.
- [x] Markup tests; `pnpm run check`.
- [ ] Local check with the seed (`scripts/video-seed.ts` with the local player's contact) in each status.
- [x] README, plan As built, `PLAN_STATUS.md`, portal 0.3.75.

## Acceptance

1. Signed in as a player, Home shows tabs Overview, Intake, CV Upload, Video Highlights, Activity, in that order; no Assets tab.
2. CV Upload shows the same CV card as the Assets tab did before (upload, create with us, approve or ask for a change, progress steps), and every CV action works and its notice shows under its button.
3. `/player?tab=assets` opens the CV Upload tab.
4. With no video, Video Highlights shows six empty columns (In review, Files missing, Editing, Ready for your review, Editing your changes, Done) and a "Send your footage" button above them; the button opens the form; sending valid links closes it and one card "Your highlight video" appears in In review.
5. A refused submission shows the reason under the Send button in the modal, and the typed links stay in the form.
6. With the video in each status the single card sits in the column above (ready for editing, editing and final check all in Editing; revision in Editing your changes).
7. The card cannot be dragged: no handle, a mouse drag does not move it, and there is no keyboard move.
8. Clicking the card (or Enter on its title) opens a modal with the status, the photo and clip links, label and clip note; Esc closes it and focus returns to the card.
9. In Files missing the modal shows the admin's note as a warning and the form with the old links; sending again moves the card to In review.
10. In Ready for your review the modal shows Open final video, Approve video and Request a revision with "n of 3 revision requests left"; Approve moves the card to Done; a revision moves it to Editing your changes and the card reads "Revision 1 of 3".
11. With 3 revisions used, the modal shows only Approve and the contact text.
12. Before Ready for your review, no final link shows on the card or in the modal; the card and modal never show an editor name, a CapCut link or a staff note.
13. A player whose GHL record has a video link and no portal video sees one card in Done that opens "Open video".
14. Overview's Next Action "Add your CV" opens CV Upload; "Highlight video missing" now has a button that opens Video Highlights.
15. Overview's Player Information shows Highlight video and Transfermarkt links (or "Not recorded").
16. An admin's `/players/<id>` still has Overview, Intake, Assets, Opportunities, Activity, Social Media, Payments, unchanged; `/players/<id>?tab=cv` opens Overview.
17. Staff boards `/video` and `/video/editing` are unchanged.
18. A new CV-ready email links to `/player?tab=cv`.
19. Light and dark mode, desktop and 375px wide: the board scrolls sideways inside the tab and the modal fits the screen.

## To confirm

None; all decided.

## Decisions

Decided 12 Nov 2026. The Options Advisor recommended the plan's recommended option on all five questions; no human answers; none falls under the human Decisions rule (no env, secrets, security, paid or hard-to-reverse change).

| # | Question | Decision | By | Reason |
|---|---|---|---|---|
| 1 | Placement | Two new tabs on the player's Home: CV Upload and Video Highlights | Senior Developer | Same page and `?tab=` addressing already exist; no new route, nav item or breadcrumb; matches "tab" in the owner's request. |
| 2 | Tab names | "CV Upload" and "Video Highlights" | Senior Developer | The owner's words; "Video Highlights" already names the staff boards, so one term across the portal. |
| 3 | Assets tab and old links | Remove the player's Assets tab; `?tab=assets` opens CV Upload (mapped in `detailTab`); Highlight video and Transfermarkt rows move to the end of Overview's Player Information (player only); new CV emails link `/player?tab=cv` | Senior Developer | No duplicate controls; emails already sent keep working; the two link rows stay visible; admin view untouched. |
| 4 | Board columns | Six in flow order: In review (incl. Uploaded), Files missing, Editing, Ready for your review, Editing your changes, Done; titles from `PLAYER_VIDEO_LABEL` | Senior Developer | Uploaded never rests in a real run, so its own column would always be empty; the six match the player labels and show the whole path; every status sits in one column (tested). |
| 5 | Where actions live | In a modal opened from the card (plan 0089 style); a "Send your footage" button above the empty board opens the same submit form | Senior Developer | Same pattern as the staff boards, reusing today's forms and `Modal`; the button covers the empty board, where there is no card to open. |

## As built

Built 12 Nov 2026 on `feat/0091-player_cv_tab_video_board`, portal 0.3.75. No migration, no new route, no API or `PlayerVideo` change, no GHL write, no mail sent.

- `lib/player-detail.ts`: `DETAIL_TABS` gains `cv` "CV Upload" and `video` "Video Highlights"; the player's tabs are Overview, Intake, CV Upload, Video Highlights, Activity; admins never get `cv`/`video` (`/players/<id>?tab=cv` is Overview). `detailTab(value, "player")` maps `assets` to `cv`. `playerNextAction`: CV items "Open CV Upload" (`tab: "cv"`); "Highlight video missing" says "Send your footage on the Video Highlights tab." with "Open Video Highlights" (`tab: "video"`).
- `components/player-detail.tsx`: the tab bar now passes the audience to `detailTab` (before, a click went through the admin list, which would have turned `cv`/`video` into Overview). CV Upload panel: sr-only `h2` and `CvCard` unchanged. Video Highlights panel: `PlayerVideoBoard`. The player's Assets panel is gone; `Assets` is admin only. Highlight video and Transfermarkt rows end the player's Player Information (`assetLinks`, shared with the admin Assets tab).
- `lib/video.ts`: `PLAYER_COLUMNS` (six, titles from `PLAYER_VIDEO_LABEL`, tones 1/4/2/4/2/3), `PLAYER_CARD_ID = "own-video"`, `playerBoardStatus`, `playerBoardColumns`.
- `components/player-video-board.tsx` (new): `PlayerVideoBoardView` (intro and CV line, "Send your footage" button with the `upload` icon in `form`, `KanbanBoard` without `onMove`, `pannable`, not `fill`), the card modal (DS `Modal` size `lg`, eyebrow column + `StatusBadge`; stays open after an action and follows the card, body keyed by status), the submit modal ("Send your footage", closes after a successful send and the reload), `PlayerVideoDetail` (the modal body, exported for markup tests), `PlayerVideoBoard` (loader). The forms (`SubmissionForm`, `ApproveButton`, `RevisionForm`, `LinkList`) moved unchanged from `player-video-card.tsx`, which is deleted. Focus goes back to the card's title after the modal closes, as on the staff boards.
- Design system (one small addition, not a new component): `TaskCardData.noPeople` hides the card's people line, so the player's card does not read "Unassigned" (a staff word). DS test added in `tests/interactions.test.tsx`.
- `lib/cv-mail.ts`: `cvAssetsLink` renamed `cvTabLink`, now `/player?tab=cv`.
- Styles: `.player-video-board` and `.modal .video-player-card` next to the plan 0076 block in `globals.css`.
- Tests: `player-detail.test.ts` (tabs, mapping, admin), `player-detail-player.test.ts` (Next Action targets), `player-detail-ui.test.ts` (player tab bar, CV Upload panel, `?tab=assets`, Overview link rows, Next Action button, admin unchanged), `player-video-ui.test.ts` (board per state and status, no handle, card face, modal per status, no staff data), `video.test.ts` (`PLAYER_COLUMNS`, `playerBoardColumns`), `cv.test.ts` and `player-cv-api.test.ts` (new link). `pnpm run check`: portal 761, search engine 71, welcome PDF 32, contact sync 24, design system 191, all passing.
- Docs: portal README (Player CV and video), cross-reference notes at the top of plans 0073 and 0076.
- Not done here: the local browser check with `video:seed` in each status (Todo 7) is left to `/fxp-qa`, which covers acceptance 2, 4-11, 13, 19 in a browser. Known from Risks: text typed in a modal form is lost when the modal is closed.

## Retro

Round 1 (12 Nov 2026, local `/fxp-qa`, screenshots): all 19 acceptance items pass. No critical or major bug; fix list empty. Two bugs below go to the human at gate 3 (merge).

| # | Bug | Severity | Root cause | Why missed |
|---|---|---|---|---|
| 1 | The board always opens scrolled to its first column; a card in Ready for your review, Editing your changes or Done is off-screen at 1440px (past In review at 375px), so the player first sees empty "Nothing here." columns | minor | `PlayerVideoBoardView` renders `KanbanBoard` with `pannable` and no initial scroll; neither the DS board nor the view brings the one card's column into view. Staff boards have cards in most columns, so it never showed there | Plan: Risks named "a one-card board looks empty" but answered it with the full path of columns, not with where the board opens; acceptance 19 only asked that the board scrolls sideways. Tests: markup tests (no layout) cannot see scroll position |
| 2 | The player's card draws an empty footer with its divider line under the tags | cosmetic | `TaskCardData.noPeople` (added in this plan) drops the people line but `<footer>` in `kanban.tsx` still renders, and `.ds-task footer` in `widgets.css` gives it `border-top` and padding; with no counts or due date it is an empty bordered strip | Code: `noPeople` was scoped to the "Unassigned" text only. Tests: the DS test checks that the people line is absent, not that the footer is |

Confirmed known risk (Risks, not a bug): text typed in the submit or revision form is lost when the modal closes.

Not tested in round 1: editor and closer roles on staff boards, CV error notices under buttons, a real email send, theme chosen via the Settings preference, Next Action for Files missing and Ready for your review, staging e2e.
