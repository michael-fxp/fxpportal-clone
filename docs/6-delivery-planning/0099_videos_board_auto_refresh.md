# Plan: Videos board auto-refresh with countdown

Status: built, not deployed (15 Nov 2026, branch `feat/0099-videos_board_auto_refresh`, portal 0.3.91).

Issue #105. The Videos board only shows other people's changes after a page reload.
Add a refresh button, top right of the board, that counts down from 5:00. At 0:00 it reloads the board and starts again; a click reloads now and resets to 5:00.

## Current state

- `apps/portal/src/components/video-boards.tsx`:
  - `useBoard(path)`: `load()` fetches with `cache: "no-store"`, swaps `data` without unmount, resolves `true`/`false`; a failure keeps old data and sets `problem`.
  - `VideoAdminBoard` (`/api/videos`) and `VideoEditorBoard` (`/api/videos/editing`) pass `load` as `onChanged` to `VideoAdminBoardView` / `VideoEditorBoardView`, both on the shared `VideoBoard`.
  - `VideoBoard`: `KanbanBoard` `toolbar` holds "Reset order" and the "could not reload" `notice` (cleared when the card signature changes). Owns `openId` (card modal) and `asking`/`busy` (drop `ConfirmModal`). Closes the modal if the open card leaves the board.
  - No refresh button exists today. The issue's "keep existing manual refresh" is met by this button's click.
- DS: `KanbanBoard` `toolbar` slot renders above the board (`apps/shared/design-system/src/components/kanban.tsx:242`); `Button`, `Alert`, `Icon` (`refresh` = `ArrowClockwise` in `icons.tsx`); styles in `apps/shared/design-system/src/styles/widgets.css`.
- Player board (`player-video-board.tsx`) is separate and out of scope.
- Tests: `apps/portal/tests/video-boards-ui.test.ts` (board markup).

## Scope

In: admin `/video` and editor `/video/editing` boards (shared `VideoBoard`); DS `RefreshCountdown` button + `useCountdown` hook; toolbar layout (button top right); tests; README Video line; PLAN_STATUS; portal 0.3.90 -> 0.3.91.
Out: player board; server push / websockets; configurable interval; persisting the timer across reloads; API or D1 changes; `video-card-modal.tsx` (not edited).

## Approach

DS (reusable, no portal knowledge)
- `useCountdown({ seconds, paused, onElapsed })` in `components/refresh-countdown.tsx`: holds `remaining`; one chained `setTimeout` of 1s per tick (no `setInterval`), cleared on unmount, on `paused`, and on `reset()`. At 0 calls `onElapsed` once. Returns `{ remaining, reset }`. Tick uses the wall clock (`Date.now()` deadline) so a throttled tab does not drift.
- `RefreshCountdown({ seconds = 300, onRefresh, paused, label = "Refresh" })`: `Button size="small" variant="secondary"` with `<Icon name="refresh" />` and `m:ss`.
  - `onRefresh: () => Promise<unknown>`. While it runs: `loading`, button `disabled`/`aria-busy`, clicks ignored. When it settles: `reset()` to full time, counting resumes.
  - Click: clears the pending timeout, refreshes now, resets to 5:00.
  - `paused`: freezes the countdown (time does not run). On unpause it continues from the frozen value (deadline = now + remaining). Only if it had already reached 0:00 when the pause began ("due") does unpause refresh once, then reset.
  - Accessible name stable: `aria-label` = "Refresh board"; time digits `aria-hidden`; `title` = "Refreshes automatically every 5 minutes". No `aria-live` on the time.
  - Hidden tab: the hook also pauses on `document.visibilityState === "hidden"` (listens to `visibilitychange`); on return it continues from the frozen value; if it was due, refreshes once.
- Export from `components/index.ts`. Brochure entry with the other buttons, if the brochure lists widgets.

Portal
- `VideoBoard` toolbar always renders (once the board has data, which it has: views only mount with data, Q5). Layout: left group "Reset order" when arranged; right group `RefreshCountdown` (`margin-inline-start: auto`). Notices under the toolbar row, not beside the button (alerts-below-buttons rule).
- `paused = openId !== null || asking !== null || busy` (Q2). The card modal owns its own forms and uploads; while it is open nothing reloads, so no inner form or upload is reset.
- `onRefresh = async () => { const ok = await onChanged(); setNotice(ok === false ? "The board could not refresh. It will try again in 5 minutes." : ""); }` (Q3). Keeps counting after a failure; old data stays. The existing signature effect still clears the notice when new data arrives.
- Keep the drop flow's "done, but the board could not reload" notice as is.
- CSS: `.video-board__toolbar` (flex, `justify-content: space-between`, wraps) in the portal stylesheet next to `video-card__form`; notice row full width below.

Tests (`video-boards-ui.test.ts` + a DS test)
- Markup: toolbar shows a button named "Refresh board" with `5:00`; "Reset order" still shows only when arranged.
- Hook with fake timers: counts 5:00 -> 4:59 per second; at 0 calls `onRefresh` once and restarts at 5:00; click calls once and resets; second click while loading ignored; paused does not call, unpause after due calls once; unmount clears the timeout; hidden tab pauses.

## Risks

- Reload during an action resets a modal form or closes the modal: paused while modal or confirm is open or busy.
- Overlapping fetches (click + timer): one in flight at a time; timer stopped while loading.
- Tab throttling drift: deadline from `Date.now()`, not tick counting.
- Screen reader noise every second: no live region, digits hidden from the name.
- Failure loop spam: one notice, replaced not stacked; next try only after 5 minutes.
- Focus: refresh swaps data without unmount; a focused card keeps its node when it stays in the same column (same as today's `onChanged`).

## Todo

- [x] DS `useCountdown` + `RefreshCountdown`, export, styles
- [x] DS tests (fake timers)
- [x] `VideoBoard` toolbar layout, pause wiring, failure notice
- [x] Portal CSS top-right placement
- [x] `video-boards-ui.test.ts` markup tests
- [x] README Video line; portal 0.3.91; PLAN_STATUS row to built
- [x] `pnpm run check`

## Acceptance

1. On `/video` (admin) and `/video/editing` (editor), a "Refresh" button with an arrow icon sits at the top right of the board and shows `5:00`.
2. The time goes down by one each second (4:59, 4:58, ...).
3. At 0:00 the board reloads without a page reload (a card moved elsewhere shows its new column) and the button shows `5:00` again.
4. Clicking the button reloads the board at once and resets it to `5:00`. While loading, the button is disabled; a double click makes one request (Network tab).
5. With a card modal open, the time stops; nothing reloads, typed text in a modal form stays. On close the time continues from where it stopped (paused at 4:12 for 60 s, shows 4:12 on close, not 3:12). Only if it had already reached 0:00 when the modal opened does the board reload once right after close, then show `5:00`.
6. With the drop confirm dialog open, the time stops too.
7. With the browser tab hidden, the time stops; on return it continues from where it stopped (or reloads once if it had already reached 0:00 when hidden).
8. If a reload fails (offline), the old cards stay, an info notice under the toolbar says the board could not refresh, and the countdown restarts at `5:00`. The next good reload removes the notice.
9. "Reset order" still appears only after the user rearranged the board, and works as before.
10. A screen reader names the button "Refresh board" and does not announce each second.
11. The player video board has no refresh button.
12. Settings > About shows portal 0.3.91.

## To confirm

None; all decided.

## Decisions

| # | Question | Choice | Reason |
|---|----------|--------|--------|
| 1 | Which boards | Admin and editor boards (shared `VideoBoard`), not player | One change covers both staff boards; player board is separate and out of scope per issue |
| 2 | Modal or confirm open | Pause; refresh once on close if due | Protects typed text and uploads in the modal; no stale board after close |
| 3 | Failed auto refresh | Info notice under the button, keep old cards, keep counting | User knows data may be stale; no spam, no extra retry logic; follows alerts-below-buttons |
| 4 | Hidden tab | Pause; refresh once on return if due | No background requests; fresh data when the user comes back |
| 5 | When countdown shows | Only once the board has loaded data | Views mount only with data; loading and error states already have their own UI |

## As built

- DS `apps/shared/design-system/src/components/refresh-countdown.tsx`: `createCountdown` (no React; one chained timeout per tick, wall-clock deadline, fires once at 0, pause freezes the countdown; resume continues from the frozen value by moving the deadline to now + remaining; fires once on resume only if it was already due when paused), `useCountdown` (adds the hidden-tab pause via `visibilitychange`), `singleFlight` (one refresh at a time) and `RefreshCountdown`. Styles `.ds-refresh-countdown` in `widgets.css`. Exported from `components/index.ts`. No brochure or Storybook entry added.
- The DS tests run in Node without a DOM, so the timing is tested on `createCountdown` and `singleFlight` with a fake clock (`tests/refresh-countdown.test.tsx`), and the button as markup. The React wiring (hook, visibility) is covered by QA in the browser. Fix round 1: pause stores the exact ms left and resume sets deadline = now + that; tests cover paused at 4:12 for 60 s and 400 s (shows 4:12, then 4:11, never fires) and paused when already due (fires once on resume, reset back to 5:00). The hidden-tab pause uses the same `setPaused` path; no DOM in the DS tests, so it stays covered by QA.
- Portal `VideoBoard` toolbar always renders: row with "Reset order" (when arranged) and the refresh button (`.video-board__refresh`, `margin-inline-start:auto`), notice under the row. Paused while a card modal or the drop confirm is open or a drop is sending. A failed refresh shows "The board could not refresh. It will try again in 5 minutes."
- Tests: `apps/portal/tests/video-boards-ui.test.ts` toolbar markup, CSS placement, player board without the button; the plan 0089 fill test now expects the toolbar before the board.

## Retro

### Round 1

QA 12/12 pass, one minor bug.

- Bug 1 (minor, criteria 5 and 7): after a pause (card modal open or tab hidden) the countdown jumped ahead instead of continuing from where it stopped (paused 60 s at 5:00, showed 3:59 on close).
  - Root cause: `createCountdown` froze only the shown value; the wall-clock deadline kept running during the pause, so on resume the remaining time was recomputed from the old deadline.
  - Why missed: the plan contradicted itself. Approach and acceptance 5 said "time stops", while the As built note chose "deadline stands" and acceptance 5 also spoke of "would have reached 0:00" during a pause. The fake-clock tests checked "resume after the deadline fires once" but not "resume shows the frozen value".
  - Decision: pause freezes; resume continues from the frozen value (deadline = now + remaining). A pause never makes the countdown due; refresh once on close or return only if it had already reached 0:00 when the pause began. Plan text aligned above.
- Criterion 12 named a page footer that does not exist; reworded to Settings > About.

Fix list:

1. `createCountdown` in `apps/shared/design-system/src/components/refresh-countdown.tsx`: on pause store `remaining`; on resume set deadline = now + stored remaining. Expected: paused at 4:12 for 60 s shows 4:12 on resume, then 4:11 a second later; paused at 0:00 (due) fires once on resume and resets to 5:00. Add a fake-clock test for both cases in `tests/refresh-countdown.test.tsx`.

Minor (for the human): none beyond Bug 1, which is fixed above. No deviation from scope.
