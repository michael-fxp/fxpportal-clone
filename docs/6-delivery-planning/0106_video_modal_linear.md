# Plan: Video modal as a Linear-style issue panel

Status: built, not deployed (portal 0.3.103, branch `feat/0106-video_modal_linear`). Staging only; do not merge.

Rework the video detail modal into a Linear-style issue panel: small eyebrow, large title, muted description, property rows with a fixed muted label column, small section headings, an activity feed, subtle horizontal lines. Rebuild the modal's dropdown on shadcn in the design system first, then use it in the portal. Staging only.

Reference: `/Users/dev/.t3/userdata/attachments/cb6a6ed1-7f38-4719-a41f-ae5e152084b3-36e3f313-1d57-47c7-8c05-e47f64f1c440.png`; https://uiarc.dev/components/screens/kanban-board (visual only).

## Current state

- `apps/portal/src/components/video-card-modal.tsx` (314 lines): `VideoCardModal` renders DS `Modal size="2xl"` with `className="video-modal"`, a `StatusBadge` eyebrow, then `VideoDetail` (`ModalSection` Details / Media / Actions; Details is a `dl.video-detail__facts`) and `VideoActivityPane` (`ModalSection` Activity with DS `ActivityTable`). The editor picker is DS `Dropdown`.
- `apps/portal/src/app/globals.css` lines ~128+: 29 `.video-modal` rules from PR #128 (13px muted labels, title 20px/600, panel padding, dark edge).
- DS: `dropdown.tsx` (single-select listbox, already on shadcn `ui/select.tsx`), `ui/dropdown-menu.tsx`, `action-menu.tsx`, `modal.tsx` (`Modal` with `eyebrow`, `description`, `aside`; `ModalSection` with icon + title), `activity-table.tsx`, `timeline.tsx`, `ui/separator.tsx`, `icons.tsx`, `index.ts`.
- Tests: `apps/portal/tests/video-boards-ui.test.ts`, `apps/portal/tests/player-video-ui.test.ts` (source test pins `<Modal open size="2xl" title={view.video.playerName}` and absence of `video-modal__list`).

## Scope

In: DS `Dropdown` ghost/inline variant (on `ui/select.tsx`); DS `PropertyList` + `PropertyRow`; DS `ModalSection` `plain` heading style (small text heading, no icon tile, top hairline); DS `ActivityFeed` (or `Timeline` feed mode, see To confirm); modal rebuild; `.video-modal` CSS folded into DS styles and removed from `globals.css`; stories; DS and portal tests; portal version bump; PLAN_STATUS; staging deploy.
Out: D1, API, routes, video actions, upload logic, activity data shape; other modals (they keep the current look); kanban board itself; uiarc code (visual reference only, no copied code or dependency).

## Approach

Font hierarchy (theme tokens only): eyebrow 12-13px/500 muted; title 24px/600, -0.015em; description 14px muted; section heading 13px/600 ink; property label 13px/500 muted; property value 14px ink; feed text 13px, time 12px muted.

1. DS `Dropdown`: add `variant?: "default" | "ghost"` (ghost: no border, transparent, hover `--surface-subtle`, value text with chevron, fits a property row) and `size?: "md" | "sm"`. Same Radix Select underneath, same keyboard and ARIA. Default unchanged.
2. DS `PropertyList` (`<dl>`, `--property-label-width` default 140px) and `PropertyRow` (`label`, `children`, optional `icon`). Under 560px label stacks above value. Exported from `index.ts`.
3. DS `ModalSection`: `variant="plain"` = small heading, `ui/separator` hairline above, no icon tile. Default unchanged.
4. DS activity feed: `ActivityFeed` rows `{ id, actor?, text, time, dateTime }` with a thin vertical rule and small dot, built on existing `ActivityRow` data so the portal mapping stays.
5. DS `Modal`: no API change; eyebrow and description props already exist. Add a `modal--panel` style hook (class prop `layout="panel"`) carrying the PR #128 rules (padding, title scale, dark edge).
6. Portal: eyebrow = breadcrumb "Videos / {status}" plus `StatusBadge`; title stays `view.video.playerName`; description = on-screen label or clip note (muted). Details become `PropertyList` rows (Status, Editor with the ghost `Dropdown` when assignable, Timeline, Revisions, CV, Note/Missing). Media, Actions, Activity use `ModalSection variant="plain"`. Handlers, forms, uploads unchanged.
7. Icons via `Icon` only; add any missing Phosphor names to `icons.tsx`.
8. Remove `.video-modal` rules from `globals.css`; keep `className="video-modal"` on the Modal only if tests need it.
9. Tests: DS tests for ghost Dropdown (role combobox, keyboard), PropertyList markup, ActivityFeed; update portal tests that pin DS markup; keep the source test string. Stories for each new piece.
10. Bump portal version; PLAN_STATUS row; `pnpm run check`; deploy to staging only.

## Risks

- Portal tests pin DS markup: update the pins in the same commit; run `pnpm run check`.
- Ghost Dropdown hides its affordance: always show the chevron, focus ring, and hover background.
- Removing `.video-modal` CSS changes other modals: new styles are scoped to new variants; other modals keep defaults.
- Two-pane layout squeezes forms at 2xl width: one column is the default (see To confirm).
- tsbuildinfo churn: do not commit `apps/portal/tsconfig.tsbuildinfo`.

## Todo

- [x] DS `Dropdown` ghost variant and size, story, test
- [x] DS `PropertyList` / `PropertyRow`, story, test, export
- [x] DS `ModalSection variant="plain"` with separator
- [x] DS `ActivityFeed`, story, test, export
- [x] DS `Modal` panel layout; move PR #128 rules into DS CSS
- [x] Portal modal rebuild; remove `.video-modal` from `globals.css`
- [x] Update portal tests; portal version bump
- [ ] `pnpm run check` (done); staging deploy (Senior Developer gate); PLAN_STATUS (done)

## Acceptance

1. Opening a video card shows a small muted breadcrumb with the status badge, then the player name as the largest text, then a muted one-line description (or nothing if the video has none).
2. Details show as rows: muted labels in one fixed-width column on the left, values aligned on the right; labels and values do not wrap into each other at 1280px.
3. Admin: the Editor row's picker looks like plain text with a chevron; click or Enter opens a list; choosing an editor and assigning works as before; disabled when busy or no editors.
4. Media, Actions and Activity have small text headings with a thin line above each; no icon tiles.
5. Activity shows as a feed (newest first, as before) with muted times; loading, failed with Retry, and empty "No activity yet." all still show.
6. Every action (assign, reassign, status moves, notes, uploads) behaves as before, and after an action the modal stays open on the same video and the activity reloads.
7. Dark theme: readable contrast, subtle modal edge, lines visible but faint.
8. At 375px the property labels stack above values, nothing overflows horizontally.
9. Other modals (CV PDF, confirm, reason, payment link) and other DS `Dropdown` uses look unchanged.
10. Keyboard: Tab reaches every control in order; Esc closes the modal; the ghost dropdown opens with Enter/Space and arrows move through options.
11. `pnpm run check` passes; no `.video-modal` rules remain in `globals.css`.

## As built

Built 17 Nov 2026, portal 0.3.103, on `feat/0106-video_modal_linear` (stacked on PR #128). uiarc kanban-board studied in headless Playwright (panel, status dropdown, 13px labels, hairlines); nothing copied.

- DS `Dropdown`: `variant="ghost"` (`fxp-dropdown--ghost`: no border or fill, chevron, `--surface-subtle` hover and open fill, focus ring; compact menu `fxp-dropdown__menu--ghost` with 34px rows and the check mark) and `size="sm"`. Same Radix Select; default markup unchanged.
- DS `PropertyList` / `PropertyRow` (`property-list.tsx`): `<dl class="ds-properties">` of `div.ds-property > dt + dd`, `labelWidth` sets `--property-label-width` (default 140px), optional `icon`, `tone="note"` tinted block; stacks under 560px.
- DS `ActivityFeed` (`activity-feed.tsx`): `ActivityRow` plus optional `actor`; `<ol class="ds-feed">` with dots on a thin rule, actor in ink, text and time muted, detail as a bordered quote; `maxHeight` scroll region like `ActivityTable`.
- DS `ModalSection variant="plain"`: decorative `ui/separator` hairline, 13px/600 heading, no icon tile. DS `Modal layout="panel"` (`modal--panel`): eyebrow 13/500 muted, title 24/600, description 14 muted, 20/24px padding, subtle dark edge, 13px form labels (the PR #128 rules).
- New styles in `apps/shared/design-system/src/styles/panel.css`, all scoped to the new classes; other modals and dropdowns unchanged.
- Portal `VideoCardModal`: `layout="panel"`, eyebrow "Videos" (admin) or "Editing" (editor) / status badge, description = clip note (omitted when empty; the Clip note row is gone). Details are `PropertyList` rows (label column 120px): Status, On-screen label, Editor, Timeline, Revisions, CV, Missing/Note (note tone). Media, Actions, Activity use `ModalSection variant="plain"`; Activity is `ActivityFeed`.
- Editor row: for an assigned admin video in a reassign status the value is the ghost `Dropdown` (reads as the current editor); choosing another editor shows a Change editor button beside it, its notice under it, and the help line. Same request as before; the picker moved out of Actions, so those steps' Actions say "Nothing to do at this step."
- `globals.css`: every `.video-modal` and `.video-detail__*` rule removed; three `.modal--panel .video-card__form` rules and the picker layout remain.
- Tests: `apps/shared/design-system/tests/panel.test.tsx` (ghost Dropdown markup and CSS scope, PropertyList, ActivityFeed, ModalSection plain); portal `video-boards-ui.test.ts` pins updated (property rows, feed, breadcrumb, Editor row picker, no `.video-modal`). Story "Overlays / Modal (issue panel)" with a keyboard play test (Enter opens, arrow and Enter choose).

## Decisions

Human said: Senior picks the best option for every question. Feedback weighed: shadcn dropdown in DS first, then portal; font hierarchy; subtle horizontal lines; explore uiarc kanban-board with Helium and recreate its components; staging only, no merge.

| # | Question | Decision | Why |
|---|---|---|---|
| 1 | Base branch | Stack on `feat/video-modal-linear` (PR #128) | Folds in the PR #128 CSS; no merge gate needed first. |
| 2 | Dropdown | Ghost inline variant of DS `Dropdown` on shadcn `ui/select.tsx` | Matches feedback (shadcn, DS first, then portal); keeps select a11y. |
| 3 | Scope | Video modal only; variants exported DS-wide, other screens unchanged | DS-first per feedback; no regressions elsewhere. |
| 4 | Layout | Single column | Matches plan 0098; forms keep full width. |
| 5 | Activity | New DS `ActivityFeed` with thin rule and dots | Linear/uiarc look; subtle lines per feedback. |
| 6 | uiarc | Visual reference only, no code copied; explore the page in Helium and recreate its visible components (property rows, headings, feed, dropdown) faithfully on DS tokens | Feedback asks for faithful recreation; license does not clearly permit copying source. fits feedback, check |

Deploy: staging only. Do not merge; do not release to production.

## To confirm

None; all decided.

## Retro

### Round 1 (QA on PR #130, 17 Nov 2026: 11/11 PASS, 3 bugs)

| # | Bug | Severity | Root cause | Why missed |
|---|---|---|---|---|
| 1 | Light theme shows current editor in muted grey | minor | Current editor passed to ghost `Dropdown` as `placeholder`, so trigger gets `is-placeholder` (muted). Dark theme overrides to ink, hiding it there. | Plan: did not say the value must be a selected value, not a placeholder. Code: reused placeholder for display. Tests: pins check markup, not the selected state; build checked mostly in dark. |
| 2 | Editor label ~14px lower than value | minor | Editor row aligns label to the centre of the whole value block (picker + Change editor + help line), not to its first line. | Plan: no row-alignment rule for multi-line values. Code: `PropertyRow` aligns centre, not top/baseline. Tests: no layout check for multi-line rows. |
| 3 | 375px: editor value indented 8px | cosmetic | Ghost picker uses -8px margin plus 8px padding so text lines up with other values; the stacked rule under 560px removes the margin but keeps the padding. | Plan: 375px acceptance only checked stacking and overflow. Code: breakpoint resets half of the offset pair. Tests: none for narrow layout. |

Decision: all three go on the fix list. They are in the reworked component, inside plan scope (DS `Dropdown` ghost, `PropertyRow`, `panel.css`, `VideoCardModal`), and the human asked for a polished modal. No deviation.

Fix list (round 1):

1. Editor value in ink in both themes: pass the current editor as the selected `value` (not `placeholder`); trigger has no `is-placeholder`; "Change editor" shows only when a different editor is chosen. Add a test pin.
2. Editor label on the same line as the editor name: property rows align the label to the first line of the value (top/baseline), so the help line and button sit below without moving the label. Other rows unchanged.
3. At 375px the editor name lines up with the other stacked values: under 560px reset both the ghost offset and its padding (or keep both), so text starts at the same x as other values; hover fill stays intact.

Lessons: check new DS variants in both themes; check rows with multi-line values; check offset pairs at every breakpoint.
