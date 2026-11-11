# Plan: Video boards, Trello-style cards and card modal

Status: built, not deployed (11 Nov 2026, portal 0.3.63 after the follow-up "fixed height, column scroll, board pan"; 0.3.62 after fix round 1; first built as 0.3.61, branch `feat/0089-video_board_trello_card_modal`). Waiting on `/fxp-qa`.

Make the Video Highlights boards work like Trello: a card shows only the key facts, a click opens a modal with every fact, link, form control and button, plus an activity history in two columns (timestamp, activity).
Why: the owner's request and the reference image of today's card, which carries facts, links and forms on the board itself.
Branch `feat/0089-video_board_trello_card_modal`, from `origin/main`. Size medium. No migration, no GHL write, no new status or move. QA: `/fxp-qa`, screenshots (fewer than 8 pages).

Note on the base: PR #65 (plan 0088) merged into `main` on 11 Nov 2026 (`7b7d1aa6`), so `main` is at portal 0.3.60 and already has `Divider` and `DecisionHistory variant="flat"`. This plan takes **0.3.61**. It does not need either 0088 piece.

## Current state

- Boards (`apps/portal/src/components/video-boards.tsx`): `VideoAdminBoardView` (`/video`, admins) and `VideoEditorBoardView` (`/video/editing`, admins and staff with the Highlight Editors hub) on the design system's `KanbanBoard`. Everything sits in the card's `actions` slot:
  - `VideoFacts`: on-screen label, clip note, timeline, revisions, last note, photo, clip, final and CapCut links; admin also Editor, CV, Missing note.
  - Forms: `AssignForm` + `MissingFilesForm` (admin, `admin_review`), `FinalCheckForm` (admin, `final_review`), `StartButton` (editor, `ready_for_editing`), `FinalForm` (editor, `editing`/`revision`), `CapcutForm` (editor, `final_review`/`player_review`).
  - `VideoBoard`: per-browser arrangement (`useBoardArrangement`), drops that change column only where `ADMIN_DROPS`/`EDITOR_DROPS` allow, `ConfirmModal` before the request, focus back on the moved card.
  - There is no video detail page; the card is the only place the forms live. The admin card title links to `/players/<contactId>`.
- Design system (`apps/shared/design-system/src`):
  - `components/kanban.tsx`: `TaskCardData` has `href` and `actions`, no open hook. The whole `article.ds-task` is the pointer drag target; `data-kanban-no-drag` and `NO_DRAG` in `components/ui/kanban.tsx` (inputs, links, buttons except the handle) opt out. Mouse drag starts after 6px, touch after 220ms. The handle is the keyboard route.
  - `components/modal.tsx`: `Modal` (sizes `md` 480, `lg` 580, `xl` 760, `2xl` 920px), `ModalFooter`, `ConfirmModal`, on Radix `Dialog` (`ui/dialog.tsx`), `styles/modal.css`. One column only.
  - History pieces: `Timeline` (dot, date, title), `DecisionHistory` (cards with a tone edge), `DataTable` (`components/feedback.tsx`, plain `fxp-table`), `RecordDataTable` (toolbar, paging: too heavy here). None is a two-column time/activity table.
- Data: `player_video_events` (`apps/portal/migrations/0020_player_videos.sql`: `actor_id`, `from_status`, `to_status`, `note`, `created_at`) records every move and every CapCut save (same from and to, note "CapCut link saved"). `apps/portal/src/server/videos.ts` reads it only for `latest_note`; no route returns the log. Seed rows use `actor_id` "seed", one event per video.
- Access today (`server/videos-route.ts`, `withVideoAccess`): gate `admin` or `editing`; an editor's list is filtered by assignment and never has `contactId`, `cvUrl`, `missingFilesNote`; a `files_missing` note is nulled for editors.
- Time format in use: `manilaTime` (`apps/portal/src/lib/player-sync.ts`): "10 Nov 2026, 2:30 AM PHT".
- Tests pinning the card markup: portal `tests/video-boards-ui.test.ts` (forms inside cards, button counts, notice order, title link), `tests/video-api.test.ts`, `tests/video.test.ts`, `tests/verify-video.test.ts`, `e2e/76-video-boards.spec.ts` (fixme until deployed); DS `tests/interactions.test.tsx` (kanban), `tests/dialog.test.tsx`.

## Scope

In:
- Minimal card on both boards, admin `/video` and editor `/video/editing` (decisions 1, 2).
- Card opens a modal; all facts, links, forms and buttons move into it; drag with confirm stays the only on-board action (decisions 3, 4, 7).
- Activity history in the modal: two columns, Time and Activity; editors get the filtered view of decision 5 (decisions 5, 6).
- DS: an open hook on the kanban card, a two-pane modal layout, an activity table; stories and tests.
- One new read route for the history. Seed with a fuller event log. Tests, both READMEs, plan 0076 "As built" note, `PLAN_STATUS.md`, portal 0.3.61.
- QA evidence with the dark-mode screenshots asked for: two images, desktop, admin board (decision 8).

Out:
- New statuses, moves, schemas or write routes; changes to `nextStatus`, `ADMIN_DROPS`, `EDITOR_DROPS`.
- The player's video card on `/player`.
- Comments, attachments, labels, due-date editing, members, checklists or other Trello features.
- Server-side card order; migrations; GHL writes; plan 0076 PR C and phase 2.
- Merge and production release.

## Approach

Follows the **Decisions** table (all eight decided 11 Nov 2026; question 5 by the human).

**1. Design system: card open hook** (`components/kanban.tsx`, `ui/kanban.tsx`, `styles/widgets.css`)
- `TaskCardData.onOpen?: () => void`. With it, the title renders as `<button type="button" class="ds-task__open" data-kanban-open>` inside the `h3` (accessible name = the title, `aria-haspopup="dialog"`), and a click anywhere on the card that is not a control calls `onOpen`.
- Drag and click do not collide: a press that moves 6px or more is a drag and its trailing click is swallowed; a press that does not move is a click. `NO_DRAG` exempts `[data-kanban-open]` (like the handle), so a drag may start on the title too. Touch: tap opens, press-and-hold drags (unchanged).
- Keyboard: Tab reaches the title button, Enter or Space opens. The handle stays the keyboard route for moving.
- `href` and `onOpen` together: `onOpen` wins for the title; the link moves into the opened view (decision 3).
- The drag overlay and `ColumnOverlay` render the same face, inert. Cards without `onOpen` do not change.

**2. Design system: two-pane modal** (`components/modal.tsx`, `styles/modal.css`, `preview/modal-demo.tsx`)
- `Modal` gets `aside?: ReactNode` and `eyebrow?: ReactNode` (line above the title, for the column name and status badge). With `aside`, the body is two panes: main left, aside right on a tinted surface, each scrolling on its own on desktop; one column under 760px, aside below main. Size `2xl`.
- Built with the `frontend-design` skill (the builder loads it before designing; precedent plan 0079): Trello's card-back composition (header with list name, sectioned main column with icon headings, activity on the right) in portal tokens, light and dark. No new colours outside tokens; section icons through `<Icon name>` (add Phosphor entries to `components/icons.tsx` as needed).
- Esc, close button and backdrop close it; focus goes back to the card's title button (Radix default). Existing `Modal` uses do not change.

**3. Design system: `ActivityTable`** (new `components/activity-table.tsx`, export, story, test)
- A real `<table>` with two visible column headers, "Time" and "Activity". Row: `{ id, time, dateTime, activity, detail? }`; `time` in a `<time dateTime>`, set as figures; `detail` (a note) as a quote under the activity text. `emptyText`, `label` (caption for screen readers). At 375px the two columns stay (time wraps to two lines).

**4. Portal: card** (`video-boards.tsx`)
- Card data: `title` (player name), `tag` (status), `people` (editor; "Unassigned" without one), `due` (end of the 24-48 hour window from `assignedAt`, only in `ready_for_editing`, `editing`, `revision`), `labels` ("Revision 2 of 3" when `revisionCount > 0`), `onOpen`. No `actions`, no `href`.
- `VideoBoard` holds `openId`. Drag rules, confirm step, arrangement, Reset order and focus return stay as they are.

**5. Portal: modal** (new `components/video-card-modal.tsx`)
- `VideoDetail` (pure, no fetching, testable with static markup): main pane sections in this order: Details (on-screen label, clip note, timeline, revisions, editor; admin: CV, Missing note, "Open player" link to `/players/<contactId>`), Links (photos, clips, final, CapCut via `OpenLink`), Actions (the existing forms, unchanged in fields, wording, requests and notice-under-button order; moved from `video-boards.tsx`). A video with no action for the viewer shows "Nothing to do at this step." in Actions.
- `VideoCardModal`: `Modal size="2xl"`, title = player name, eyebrow = column title + status, `aside` = "Activity" heading + `ActivityTable`.
- After an action succeeds: the board reloads, the modal stays open on the same video with its new status, forms and a refetched history. A failure keeps the typed input and shows the notice under its button. If the video is gone from the reloaded list, the modal closes.
- Editor board uses the same modal with `EditorVideo`: no CV, no Missing note, no player link.

**6. Activity data**
- `lib/video.ts`: `VideoActivity = { id; at: string; actor: string; text: string; note: string | null }`, pure `activityText(from, to)`:

| Event | Text |
|---|---|
| to `uploaded` from none | Links submitted |
| `files_missing` to `uploaded` | Links corrected |
| to `admin_review` | Moved to In review |
| to `files_missing` | Marked files missing (+ note) |
| to `ready_for_editing` | Editor assigned |
| `ready_for_editing` to `editing` | Editing started |
| to `final_review` | Final video sent for check |
| `final_review` to `editing` or `revision` | Returned to editor (+ note) |
| to `player_review` | Passed to player |
| `player_review` to `revision` | Player asked for changes (+ note) |
| to `done` | Player approved |
| same from and to | CapCut link saved |

  The Activity cell reads "<actor>: <text>", the note under it.
- `server/videos.ts`: `listVideoActivity(database, id, actor)`: one query on `player_video_events` LEFT JOIN `account`, newest first (`created_at DESC, rowid DESC`), capped at 100 rows. Actor name: account name; a player account reads "Player"; `seed` or unknown reads "System".
- Editors (decision 5, human): 404 "Video not found." unless assigned (same words as today); rows start at the assignment event (`to_status = 'ready_for_editing'`); no `files_missing` note; other people read as their role ("Admin", "Player"), the editor's own rows as their name. The filter is on the server; the response has no ids of other accounts and no contact data.
- Route: `GET /api/videos/[id]/activity` (`app/api/videos/[id]/activity/route.ts`), `withVideoAccess(request, "editing", ...)`, `cache-control: no-store`, answer `{ activity: VideoActivity[] }`. Fetched when the modal opens and after each action (decision 6); loading and failure states inside the Activity pane ("Loading activity…", "The activity could not be loaded." + Try again under it).
- Time shown with `manilaTime(at)`.

**7. Seed and verify**
- `seedVideoSql`: write the full path of events each seeded status implies (submitted, review, assigned, started, final sent, ...), minutes apart, with the editor as actor where an editor acted, so the history has several rows. `CLEAR_SEED_SQL` unchanged (events cascade).
- `scripts/verify/video.ts`: one check that the activity route answers for an admin and refuses an unassigned editor.

**8. Tests**
- DS `tests/interactions.test.tsx`: click opens; Enter and Space open; a drag does not open; pressing the handle does not open; a card without `onOpen` has no button besides the handle. `tests/dialog.test.tsx`: two-pane `Modal` renders the aside, closes on Esc, returns focus. New `tests/activity-table.test.tsx`.
- Portal `tests/video-boards-ui.test.ts`: rewrite the card assertions (each card: handle + open button only, no form, no link); form, notice-order and access assertions move to `VideoDetail`. `tests/video-api.test.ts`: activity route (401, 403 closer, 404 other editor's video, editor's filtered rows, admin's full rows, order). `tests/video.test.ts`: `activityText` for every row of the table.
- `e2e/76-video-boards.spec.ts` (still fixme): open a card, see Time and Activity headers.
- `pnpm run check` at the repo root before push.

**9. Docs:** `apps/portal/README.md` (Video Highlights section), `apps/shared/design-system/README.md` (`onOpen`, two-pane `Modal`, `ActivityTable`), plan 0076 "As built" (cards no longer hold forms), `PLAN_STATUS.md`, portal `package.json` 0.3.61.

## Risks

- Click against drag: a small mouse wobble opens instead of dragging, or a drag end opens the modal. Mitigation: one rule (6px), the trailing click swallowed after a drag, interaction tests for both.
- Radix `Dialog` renders in a portal, so the portal's static-markup tests cannot see the modal. Mitigation: the content is the pure `VideoDetail`; the shell is tested in the DS with jsdom.
- Data exposure to editors through the history (admin notes to the player, admin names, events before assignment). Mitigation: server-side filter as the human decided (decision 5), API tests for an editor.
- The modal's video changes under it (board reload, another admin's move). Mitigation: the modal reads the video from the reloaded list by id; stale actions answer 409 with today's message under the button.
- Unsent input lost on reload. Mitigation: modal content keyed by video id, not by status; only a successful action resets its own form.
- Long history. Mitigation: 100-row cap, the aside scrolls on its own.
- Other `KanbanBoard` and `Modal` users (stories, `ConfirmModal`, `ReasonModal`, `PaymentLinkDialog`). Mitigation: both changes are opt-in props; existing DS tests stay green.
- Admin loses the one-click player link on the board. Mitigation: "Open player" is the first link in the modal's Details.

## Todo

- [x] Branch `feat/0089-video_board_trello_card_modal` from `origin/main`; carry this plan and the `PLAN_STATUS.md` row over
- [x] Load the `frontend-design` skill; settle the modal and card design in portal tokens, light and dark
- [x] DS: `onOpen` on the kanban card, drag/click rule, styles, story, tests
- [x] DS: two-pane `Modal` (`aside`, `eyebrow`), styles, preview demo, tests
- [x] DS: `ActivityTable`, export, story, test; icons added to `icons.tsx` if needed
- [x] `lib/video.ts`: `VideoActivity`, `activityText`; tests
- [x] `server/videos.ts`: `listVideoActivity` with the editor filter; route `GET /api/videos/[id]/activity`; API tests
- [x] Portal: minimal cards; `VideoDetail` and `VideoCardModal`; forms moved, unchanged; UI tests rewritten
- [x] Seed with a fuller event log; verify script check
- [x] e2e spec step (fixme), READMEs, plan 0076 note, `PLAN_STATUS.md`, portal 0.3.61
- [x] `pnpm run check`; push; PR without AI credit
- [ ] `/fxp-qa`: screenshots incl. dark-mode board and dark-mode modal

## Acceptance

1. On `/video` (admin) each card shows only: player name, status badge, editor avatar and name (or "Unassigned"), a due date while the video is on the editing clock, and "Revision n of 3" when there is one. No form, no input, no link and no button other than the drag handle and the name.
2. The same holds on `/video/editing`.
3. Clicking a card (name or empty area) opens a modal titled with the player's name, showing the column name and status.
4. Tab to a card's name and press Enter or Space: the same modal opens. Esc, the close button and a click outside close it, and focus is back on that card's name.
5. Dragging a card does not open the modal. Dragging Final Check to Player Review (admin) and To Start to Editing (editor) still asks to confirm and moves the card; a drop on any other column is still refused with "Cannot move here". Reordering cards and columns and Reset order work as before.
6. The admin modal of a video in Review holds the Editor dropdown with "Assign editor" and the "What is missing" field with "Mark files missing"; in Final Check it holds "Pass to player" and the note field with "Return to editor". Each works from the modal and the card moves column behind it.
7. The editor modal holds "Start editing" (To Start), the final and CapCut link fields with "Send for final check" (Editing, Revision), and the CapCut field with "Save CapCut link" (Final Check, Player Review). Each works from the modal.
8. A failed action shows its message directly under the button pressed, and what was typed stays.
9. After a successful action the modal stays open and shows the new status, the forms of the new step (or "Nothing to do at this step.") and a new first row in the history.
10. The modal shows on-screen label, clip note, timeline, revisions, the last note and every photo, clip, final and CapCut link; links open in a new tab. The admin modal also shows Editor, CV (link or "No CV"), the Missing note on a Missing Files video, and "Open player", which goes to `/players/<id>`.
11. The modal has an "Activity" table with exactly two column headers, "Time" and "Activity", newest row first. Times read like "10 Nov 2026, 2:30 AM PHT". A move with a note shows the note under its row.
12. As an editor: the modal has no CV, no Missing note, no player link; the history starts at "Editor assigned", shows no missing-files note, and names other people only as "Admin" or "Player".
13. `GET /api/videos/<id>/activity`: signed out 401; a closer or a player 403; an editor asking for a video not assigned to them 404 "Video not found."; the editor's answer contains no contact ID, CV link, missing-files note or other account's ID.
14. Statuses, routes and request bodies of the existing actions are unchanged; a stale action still answers "This video is not at that step any more. Reload the board."
15. Desktop: the modal is two panes (details and forms left, Activity right). At 375px it is one column with Activity below, nothing cut off or scrolling sideways, and the board still scrolls sideways.
16. Light and dark: card, modal, forms and table are readable, with no white panel in dark mode.
17. QA evidence on the PR includes a dark-mode screenshot of the admin board and a dark-mode screenshot of the open video modal.
18. No request to GHL is made by opening a card or loading the history.

## To confirm

None; all decided.

## Decisions

Decided 11 Nov 2026. The Options Advisor agreed with the first option on all eight questions.

| # | Question | Decision | By | Reason |
|---|---|---|---|---|
| 1 | Which boards | Both: admin `/video` and editor `/video/editing` | Senior Developer | Both boards share `VideoBoard` and the forms; one UX, one set of tests; a split would leave two card styles to keep up. |
| 2 | What stays on the card | Player name, status badge, editor avatar + name (or "Unassigned"), due date while on the editing clock, "Revision n of 3" when any. The repeated "Editor:" line, "CV: No CV" and the clip link leave the card | Senior Developer | The facts needed to scan a column and spot late or looping work; the rest is one click away in the modal. |
| 3 | Card title | The whole card, title included, opens the modal; "Open player" link inside the modal (admin only) | Senior Developer | One click target, no link-or-modal guess; the title button is the keyboard route; the player link stays one step away. |
| 4 | Forms and buttons on the card | None on the card; drag with confirm stays the only on-board action | Senior Developer | What the owner asked for (Trello-style); the two confirm drags already exist and are tested, so nothing is removed. |
| 5 | Editor view of the activity history | Editors: from their assignment on; no missing-files note; other people shown as "Admin" or "Player". Admins: the whole log with names | Human | Human answer (data exposure). Filter on the server. |
| 6 | When the history loads | On modal open from the new `GET /api/videos/[id]/activity`, and again after each action; `withVideoAccess` "editing" gate plus the assignment 404; content as decision 5 | Senior Developer | Keeps the board list small and the log fresh after an action; one read route, no change to existing routes. |
| 7 | Modal layout and address | Two panes (details and forms left, Activity right), `2xl`, one column on mobile; no address change. Designed with the `frontend-design` skill (the human's request; builder instruction) | Senior Developer | Trello's card-back layout; forms and history visible together on desktop; no routing work or deep-link access cases. |
| 8 | Screenshots | Two images, dark mode, desktop, admin board: the board, and the modal open over it | Senior Developer | Covers both readings of the human's "a single screenshot in dark mode of the board, and the video modal". |

## As built

11 Nov 2026, branch `feat/0089-video_board_trello_card_modal` from `origin/main` (`7b7d1aa6`), portal **0.3.61**. No migration, no GHL write, no mail, no new status or move; the existing routes and their bodies are untouched. One new read route.

| Part | What was built |
|---|---|
| DS card open hook | `TaskCardData.onOpen`. The title renders as `button.ds-task__open` (`data-kanban-open`, `aria-haspopup="dialog"`); one click handler on the card takes the title (pointer, Enter, Space) and the empty areas. `opensCard(target, travel, dragged)` in `ui/kanban.tsx` is the one rule: not on another control, not after 6px of travel (`DRAG_DISTANCE`, which the mouse sensor now reads too), not after the card was lifted. `NO_DRAG` exempts the open button. A click on an empty area first focuses the title, so the dialog hands focus back there. The drag overlay shows the title as inert text. `onOpen` wins over `href`. |
| DS two-pane modal | `Modal` props `aside`, `eyebrow`, `asideLabel`; new `ModalSection` (icon gutter, heading, content in line). `.modal--split`: fixed header with a hairline, panes `1.15fr / 1fr`, each scrolling on its own, the aside on `--surface-subtle`; under 760px one column, aside below, the modal scrolls as one. Tokens only. The header now wraps the title in `.modal__heading` for every modal (no visual change without an eyebrow). |
| DS `ActivityTable` | `components/activity-table.tsx`: `<table>` with a screen-reader caption, headers Time and Activity, `<time dateTime>` in tabular figures, `detail` as a quote with an accent edge, `emptyText`. Styles in `modal.css`. |
| Design (`frontend-design` skill) | Loaded before designing. Direction: the back of a Trello card in portal tokens, no new colour or font. The eyebrow says where the card sits (board icon, column name, status badge) above a 20px title; sections have Trello's icon gutter (Details, Links, Actions; Activity); the one distinct element is the Activity pane, a tinted ledger with small-caps headers, figure-set times that wrap to two lines and notes as quotes on a gold edge. Checked in a browser on the DS preview: desktop light and dark, 375px dark. Icons already in `icons.tsx` (`requests`, `paperclip`, `bolt`, `clock`, `board`, `arrow-right`); none added. |
| Portal card | `cardOf` in `video-boards.tsx`: title, status tag, editor (the board prints "Unassigned"), `due` from `videoDue` ("8 Nov", end of the 48 hours, Manila time, only in `ready_for_editing`, `editing`, `revision`), `labels` from `revisionLabel`. No `actions`, no `href`. `VideoBoard` holds `openId`, adds `onOpen` to every card, closes the modal if its video leaves the list, and puts focus on the card's name after a close when the card was re-made in another column. |
| Portal modal | `video-card-modal.tsx`: the forms moved from `video-boards.tsx` with fields, words, requests and notice order unchanged; `VideoDetail` (pure: Details with "Open player" first for admins, Links, Actions or "Nothing to do at this step."), `VideoActivityPane` (pure: loading, failed, table), `useVideoActivity`, `VideoCardModal` (keyed by video ID). After an action: board reload, then the history again. `useVideoAction`, `Notice`, `OpenLink` are re-exported from `video-boards.tsx` for the player's card. |
| Activity data | `lib/video.ts`: `VideoActivity`, `activityText` (the plan's table; an event with no known from status still reads), `videoDue`, `revisionLabel`. `server/videos.ts`: `listVideoActivity`, newest first (`created_at DESC, rowid DESC`), 100 rows (`ACTIVITY_LIMIT`). Route `app/api/videos/[id]/activity/route.ts`, `withVideoAccess(..., "editing")`, `no-store`. |
| Editor filter (decision 5) | In `listVideoActivity`, in SQL and before the cap: 404 "Video not found." unless assigned; rows from the last move to `ready_for_editing` on (by time, then insert order); the note of a `files_missing` move is nulled; a player account reads "Player", the editor's own rows their name, everyone else "Admin". The answer has only `id, at, actor, text, note`. |
| Seed | `seedVideoSql` writes the whole path of events each status implies (`seedPath`), two minutes apart and ending now, the editor as actor of the editor's moves, `seed` otherwise; `assigned_at` is the assignment event's time. `CLEAR_SEED_SQL` unchanged. |
| Tests | DS 181 (was 170): `opensCard` click, keyboard, drag and other-control cases, the card's markup with and without `onOpen`, two-pane `Modal` markup and styles, `ActivityTable`. Portal: `video-boards-ui.test.ts` rewritten (cards carry only the handle and the name on both boards in every status; card facts; admin and editor `VideoDetail`; activity pane; forms and requests unchanged in source), `video-api.test.ts` (admin's full log, editor's filtered log, 401/403/404, cap and order, seed log), `video.test.ts` (`activityText`, `revisionLabel`), `player-video-ui.test.ts` (CV line now in the modal). Stories with play checks: `KanbanBoard (cards open a modal)`, `Modal (two panes)`, `ActivityTable`. `e2e/76-video-boards.spec.ts` has the open-a-card step (still fixme). |

### Fix round 1 (11 Nov 2026, portal 0.3.62)

Retro bug 1 fixed, design system only. `TaskCard` no longer keeps a flag that waits for a click. Its mark is a `CardDrag` (`lifted`, `dropped`): `NOT_DRAGGED` on `pointerdown`, `liftCard()` while the card is lifted, and `dropCard(mark, now)` in an effect when `lifted` goes back to false. The click asks the new pure `endsDrag(mark, detail, at)` in `ui/kanban.tsx`: only a pointer click (`detail` above 0) can be a drag's own, and only while the card is held or within `DRAG_CLICK_WINDOW` (300ms) of the drop, measured with `event.timeStamp`. So a click with no pointer (Enter, Space, a screen reader) is never refused because of an earlier drag, whether the drag was with the mouse, touch or the keyboard handle; the click a drag ends with is still refused if the drag engine lets it through; a mouse click after a drag opens at once as before (its `pointerdown` starts a new mark). `opensCard` and cards without `onOpen` are unchanged.

Tests: DS 184 (was 181). Three tests in `interactions.test.tsx` walk the events in order through the pure functions: lift, drop with no click, then a `detail` 0 click opens; the keyboard handle (lifted with no `pointerdown`, twice in a row); the trailing pointer click inside and after the window. The story `KanbanBoard (cards open a modal)` and the fixme step in `e2e/76-video-boards.spec.ts` now pick the card up with its handle, cancel with Escape, and open with the first Enter (no write). Not run: the story play check and the e2e step (neither is part of `pnpm run check`), and no browser walk of a real mouse or touch drag followed by Enter; that is for `/fxp-qa`.

### Follow-up: fixed height, column scroll, board pan (11 Nov 2026, portal 0.3.63)

The owner asked for three more things on both Video boards, "like Trello". Built in the design system as two opt-in props on `KanbanBoard`, `fill` and `pannable` (both off by default, so other boards do not change), and turned on in `VideoBoard` (`video-boards.tsx`). The two pages did not change: their `.admin-grid` wrapper is already a direct child of the shell's page area.

- **Fixed height (`fill`).** No header height is written down. While the page holds a filled board, `app.css` makes the shell exactly as tall as the viewport (`.app-shell:has(.ds-kanban--fill)`: `height:100dvh`, with `100svh` first as the fallback), so the flex column `app-main` gives the page area what is left under the top bar; the page area and the board's wrapper (`.app-content>:has(>.ds-kanban--fill)`) become flex columns that hand that height on, and `.ds-kanban--fill` takes it (`flex:1 1 0; height:100%`). The board's one grid row is `minmax(0,1fr)`, so every column is as tall as the board. The board is never shorter than 260px: on a very short viewport the page area scrolls. Outside the shell the parent needs a height of its own; with none, the board grows with its cards as before.
- **Columns scroll on their own.** In a filled board a column is `auto minmax(0,1fr)`: the head stays, and the card list (`ul.ds-kanban__cards`, marked `data-kanban-scroll`) has `overflow-y:auto`, `overscroll-behavior-y:contain` and a thin scrollbar in the line colour. The list is 4px wider than its cards so a focus ring is not cut. The "Cannot move here" notice sits on the column, not in the list, and the empty state is in the list, so both show as before. dnd-kit scrolls the list while a card is held near its top or bottom edge.
- **Board pan (`pannable`).** `useKanbanPan` in `ui/kanban.tsx` puts pointer handlers on the board. The pure `startsPan({ pointerType, button, target, onScrollbar })` decides: only the main button of a mouse or pen (touch keeps the browser's own scroll), never on a card (`[data-card-id]`), a handle, a button, a link, a form control or a scrollbar (`pressOnScrollbar`). Card and column drags listen only on cards and handles, so the two never meet. Nothing moves until the press has travelled 6px sideways (`DRAG_DISTANCE`), so a click stays a click; then the board captures the pointer, gets `data-panning` (grabbing cursor, no text selection, no snap) and follows the pointer one to one (`panScroll`), with no momentum and no animation. The click the release sends is stopped in the capture phase. The card modal is not inside the board, so selecting text there is untouched. Wheel, trackpad and keyboard scrolling did not change.
- **Decided while building:** with a mouse (`hover:hover` and `pointer:fine`) a pannable board has no scroll snap at all, not only while panning. With snap on, the board jumped up to a column's width when the button came up (seen in the browser: a 100px pan snapped back to 0). Touch keeps the snap.

Acceptance:

1. `/video` and `/video/editing` at 1280x800 and 375x700: the page does not scroll, the board ends at the page area's bottom padding, every column has the same height.
2. A column with more cards than fit scrolls inside itself; its head does not move; Tab or focus on a card below the fold scrolls only that list.
3. A mouse press on a column's background, on the gap between columns or on a column title, moved sideways, scrolls the board by the same distance; no click follows and no modal opens.
4. A press on a card still lifts the card (no pan); a click on a card still opens its modal; text in the modal can be selected.
5. Dragging a card to the bottom edge of a long column scrolls the list, and the drop lands there.
6. A touch press never pans; boards without the props render the same markup as before.

Tests: DS 190 (was 184): `startsPan` (pointer types, buttons, every refused target), `pressOnScrollbar`, `panScroll`, the markup of `fill` and `pannable` and of a board without them, and the style rules. Portal: one new test in `video-boards-ui.test.ts` (both boards carry the two classes and every column's list is a scroller). Story `KanbanBoard (fixed height, columns scroll, board pans)` with a 24-card column and a play check (not run: it is not part of `pnpm run check`).

Checked in a browser (headless Chromium through Playwright, local dev server and local D1, admin, dark theme): acceptance 1 to 5 on `/video` (1, 2 also on `/video/editing`), with a "Ready for Editing" column of 8 seeded cards; point 6's touch case with a made-up `pointerType: "touch"` event only. Not checked: a real touch device, a real pen, Safari and Firefox, light theme, the editor's own sign-in, and the Storybook story. That is for `/fxp-qa`.

### Decided while building

- **A data gap the plan did not name:** an editor's video with no assignment event in the log (old or hand-seeded rows). Built as: rows from `assigned_at` on; with no `assigned_at` either, no rows. Never the whole log.
- **A `files_missing` row after the assignment** cannot come from the workflow; if one exists, an editor sees the row and not its note.
- **Editor's view of the seed or a deleted account:** "Admin", since the owner's decision allows only "Admin" or "Player" for other people. Admins read "System".
- **A CapCut save's note** ("CapCut link saved") repeats its text, so the history sends no note for it.
- **The CapCut form empties its field after a save that worked** (the video stays at its step, so the form stays; the plan's "only a successful action resets its own form").
- **Activity failure state:** Try again, with "The activity could not be loaded." under it, as the repo rule on notices and `BoardState` do. The plan's wording had the text first.

### Not done, or different from the plan

- **No jsdom tests.** The plan asks for DS interaction tests (click, Enter, Space, drag, Esc, focus return) "with jsdom"; the repo has no DOM test library and adding one is a dependency change outside this plan. The rule is the pure `opensCard`, tested for each case; markup is tested as rendered; the real clicks, keys, Esc and focus return are in the Storybook play functions and the e2e step, and are for `/fxp-qa` to confirm in a browser (acceptance 3, 4, 5, 9, 15, 16).
- **`scripts/verify/video.ts` not changed.** That file is the demo-video encoder of `/fxp-qa` (ffmpeg arguments), not a check of the video workflow, so a route check does not belong there. `tests/video-api.test.ts` covers what the plan asked of it: the route answers an admin and refuses an unassigned editor.
- **Not checked in a browser against the portal:** only the DS preview was. Acceptance 17 (QA screenshots) is QA's.

## Retro

**Round 1 (11 Nov 2026, portal 0.3.61; `/fxp-qa` local, screenshots, PR #67, head `17ef8877`).** 18 pass, 0 fail, 1 bug. QA rated it minor; the Senior Developer rates it **major**, so there is a fix round.

| # | Bug | Severity | Root cause | Why it was missed |
|---|---|---|---|---|
| 1 | After a card was dragged, the first Enter or Space on its name does not open the modal; the second does (acceptance 4). 5 of 5 after a mouse drag (refused drop or reorder). | Major (QA: minor). A keyboard defect in a new design-system affordance that every later board inherits. By reading the code it is not only mouse-then-keyboard: a move with the keyboard handle sets the same flag (`lifted` is true for a keyboard hold too), so a keyboard-only user who reorders a card in its column, or picks it up and cancels with Escape, loses the next Enter on the name. That path was not walked by QA and is to be confirmed in the fix round. No data loss; a second press works. | `TaskCard` in `components/kanban.tsx` keeps `dragged` in a ref: set during render while `item.lifted`, cleared only in the card's `onPointerDown` and `onClick`. It assumes a click always follows a drag. It does not: dnd-kit's sensor stops the trailing click at the document in the capture phase once the drag is active (`core.esm.js`, `stopPropagation` on `click`, removed 50ms after detach), so the card's `onClick` never runs and the flag stays true. A keyboard move sends no pointer event and no click at all (`onHandleKeyDown` prevents default, `noSpaceClick`). The next activation with no `pointerdown` before it (Enter, Space, a screen reader's click, `detail` 0) reads the old flag, `opensCard(..., dragged = true)` says no, and only then is the flag cleared. A mouse click is fine because its `pointerdown` clears the flag first. | Code: the flag's life was tied to a click that the drag engine already swallows; nothing clears it when the drag ends. Tests: `opensCard` is pure and tested per case, but the ref's life in `TaskCard` (set, cleared, in which order of events) has no test; the repo has no DOM test library (see **Not done**), and the Storybook play check and the e2e step open a card that was never dragged. Plan: section 1 and the risk "a drag end opens the modal" named the swallow, not its end; acceptance 4 and 5 never join a drag with a later key press. |

Fix (in scope, design system only, for fix round 1): the "was dragged" mark must end with the drag, not with the next click. Expected behaviour:

- After any drag of a card (mouse, touch or keyboard handle; dropped, refused, cancelled, reordered), the first Enter or Space on its name opens the modal, and so does a screen reader's click.
- A drag still never opens the modal: not on release over the same card, not when the drag started on the name, not after the 12px-out-and-back press QA tried.
- A click with the mouse after a drag still opens at once; a card without `onOpen` does not change.
- A test pins the order of events (lift, drop with no click, then a `detail` 0 click opens), as a pure function if the repo still has no DOM library; the kanban story's play check or the e2e step gains "drag, then Enter opens".

Suggested shape, the builder decides: clear the mark when `item.lifted` goes back to false, after the 50ms in which dnd-kit may still let a trailing click through (or compare a drag-end time with the click's time), and drop the reliance on `onClick` to clear it.

Observations, judged:

- **Modal open once on the first cold load of `/video`, without a click from QA: not explained by the code, most likely the driver.** `VideoBoard` starts with `openId` null (`useState(null)`); the only writer of an ID is a card's `onOpen`, which only `TaskCard`'s `onClick` calls. Nothing reads the address, storage or a query to open a card, and the bug 1 flag can only block an open, never cause one. So a click event did reach a card. Likely source: a click from the Playwright script or the sign-in helper landing on the first card while the cold server was still compiling (the report notes another misclick, on `/onboarding`); React also replays a click made on server-rendered markup before hydration, which would make such a click look delayed. Not reproduced in 5 loads; no change asked. If it is seen by a person, reopen.
- No success message after an action: as before this PR; not in this plan.
- Focus on the board region after a confirmed mouse drag: code not changed here (`video-boards.tsx` focuses the handle only after a keyboard move); not in this plan.
- Seed names carry the old status in brackets: seed artefact.

What QA did not test, and what covers it:

| Gap | Automated tests | Still to see in a browser |
|---|---|---|
| Activity loading and failure states | `video-boards-ui`: `VideoActivityPane` markup for loading and failed, the notice under Try again | The fetch itself failing and Try again loading the rows (`useVideoActivity` has no test) |
| 100-row cap | `video-api`: newest 100 at most, order and tie-break, the editor's cap counts only their rows | Nothing needed |
| Modal closes when its video leaves the list | None (an effect in `VideoBoard`; the tests render static markup) | Yes, for example the video moved in a second tab, then an action or reload in the first |
| Moving a card with the keyboard handle | `interactions`: `stepLayout`, `dropLayout` (pure). Nothing on the real handle with `onOpen` cards | Yes, and with bug 1 in mind: reorder or cancel with the handle, then Enter on the name |
| Touch (tap opens, press-and-hold drags) | `canStartDrag` only; the touch sensor (220ms, 8px) and the tap have no test | Yes, on a touch device or emulation; the bug 1 fix must hold after a touch drag too |
| A real player action in the history | `video-api`: a player account reads "Player"; `video.test`: `activityText` rows | Part B on staging, if a player flow is walked |
| Editor sees no missing-files note | `video-api`: the note is nulled for an editor | Nothing needed |
| Staging end-to-end | `e2e/76-video-boards.spec.ts` step, still fixme | Part B, after gate 2 |

**Fix round 1 (11 Nov 2026, portal 0.3.62).** Bug 1 fixed as asked: the mark ends with the drag (`endsDrag`, see **As built, Fix round 1**), with tests that pin the order of events. The keyboard-handle trigger was not reproduced in a browser first; by the code it was real (lifted during render with no `pointerdown` or click to clear it) and the same fix covers it. To confirm in QA: mouse drag (dropped, refused, reordered), keyboard move and cancel, and a touch drag, each followed by one Enter on the name.
