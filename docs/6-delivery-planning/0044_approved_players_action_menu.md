# Plan: One Action menu for Approved Players

Replaces the CV, Video, TM and Profile columns and the workflow icon buttons of **Approved Players** (`/approved-players`) with one **Actions** dropdown per row: the links, the profile copy and the current workflow actions in one menu. Copies are confirmed with a new toast.

Status: built and deployed, 28 Oct 2026 (commit e1c0c16, GitHub run 40626952384: deploy-portal succeeded in 74 s, engine job skipped, health ready); decisions made (see **Decisions**). See **As built**. Same idea as `0042` for Player Approvals.

```mermaid
flowchart LR
  Row["Player row"] --> Menu["Actions menu (···)"]
  Menu --> Links["Open / Copy: CV, video, TM<br/>Copy profile"]
  Menu --> Sep["divider"]
  Sep --> Flow["Workflow: Mark complete, Pause,<br/>Unpause, Renew (by tab)"]
  Links -->|"copy"| Toast["Toast: 'CV link copied'"]
  Flow --> Confirm["existing confirm / reason dialog"]
```

## Current state (from the code)

- `columns` in `src/components/players-page.tsx` has 11 columns. **CV**, **Video** and **TM** each hold two icon buttons (`LinkPair`: open in a new tab, copy link; both disabled without a link). **Profile** is a copy icon (`ProfileCopy`, text from `profileText`: name plus the three links). **Actions** holds icon buttons by tab (`ROW_ACTIONS`): Active has Mark complete and Pause, Paused has Unpause, Completed has Renew; Onboarding shows "Not available for onboarding players". A copy shows a tick on the icon for 1.5 s.
- Workflow clicks open the existing confirm or reason dialog, then `POST /api/approved-players/<id>/workflow`, then a status line above the table (`notice`).
- The design system has `ActionMenu` (flat list of `{ label, onSelect, tone?, disabled? }`, no divider) and a `Toast` that is only an alias of `Alert` (inline, no floating, no timeout).
- No unit or Playwright test touches these icon buttons.

## Design

1. **One column, `Actions`**, with `<ActionMenu label="Actions for <name>" items=[…] />`. The CV, Video, TM and Profile columns are removed (11 columns become 7).
2. **Items, in this order**

| Group | Items | Notes |
|---|---|---|
| Links | Open CV, Copy CV link, Open video, Copy video link, Open TM, Copy TM link, Copy profile | **Open** uses `window.open(url, "_blank", "noopener,noreferrer")` in the click; a missing link disables its two items (as the icons do today); **Copy profile** is always enabled |
| divider | | |
| Workflow | Active: Mark complete, Pause. Paused: Unpause. Completed: Renew | The same dialogs and API as today |

   The Onboarding tab has the Links group only (no workflow, no divider), so the "Not available" text goes.
3. **Design-system: divider in `ActionMenu`.** The `items` list accepts `{ divider: true }` entries, rendered as `<div role="separator">` (1 px line, theme tokens, light and dark). Arrow keys still move across buttons only. The menu gets `max-height: calc(100vh - 24px)` with `overflow-y: auto`, because 10 items are about 440 px tall.
4. **Design-system: toast (built).** `Toast` (the pill: a filled green check or yellow warning, sizes `md` and `sm`), `ToastProvider` and `useToast()`; the old `Toast` alias of `Alert` was unused and is removed. One floating message at a time at the bottom centre, `role="status"` and `aria-live="polite"`, a Phosphor `check` icon (or `warning` for an error), gone after about 2.5 s, no animation under `prefers-reduced-motion`. `ToastProvider` is mounted once in `PortalShell`, so any page can call `toast("CV link copied")`.
5. **Copy messages:** "CV link copied", "Video link copied", "TM link copied", "Profile copied"; a blocked clipboard shows "Could not copy" (today it fails silently).
6. **Testable menu:** move the item list into a pure function (`playerMenuItems(player, tab, handlers)`) so tests can check it without clicking.
7. **Cleanup:** remove `LinkPair`, `ProfileCopy`, `RowActions` and the icon-based `ROW_ACTIONS`; keep the workflow action list (label and action per tab). `IconLink`, `IconButton` and their styles stay in the design system.
8. **Unchanged:** tabs, search, filters, paging, the Window and other columns, the confirm and reason dialogs, the workflow API and GHL writes, and the status line for workflow results.

## Todo

- [x] Design system: divider entry and `max-height` in `ActionMenu` (+ dark theme rule, story, test).
- [x] Design system: `Toast`, `ToastProvider` and `useToast` (`components/toast.tsx`, `styles/toast.css`, Storybook stories Toast and Toast provider, `tests/toast.test.tsx`). Built 28 Oct ahead of the menu; shown in Storybook, light and dark; replaced the unused `Toast = Alert` alias.
- [x] `PortalShell`: mount `ToastProvider`.
- [x] `players-page.tsx`: `playerMenuItems`, one `actions` column, drop the four columns and the old components; copy handlers call `toast`.
- [x] Portal tests: items by tab (Active, Paused, Completed, Onboarding), disabled link items without a URL, copy profile text, divider only when both groups exist.
- [x] `e2e` (new spec, read-only): open the Actions menu of the first Active row, see the items and the divider, Copy profile shows the toast (grant clipboard permission), Escape closes the menu. Never click a workflow item in production (it writes to GHL).
- [x] Look at it in a browser at 1440×900 and a phone width, light and dark: a row near the bottom (menu flips or scrolls), a row with no links, each tab.
- [x] README, `PLAN_STATUS.md` row; `pnpm run check`.
- [ ] Deploy through the normal push (the owner commits and pushes).

**Done when:** every Approved Players row has one Actions menu with the link items, Copy profile and the workflow actions of its tab, the four old columns and the icon buttons are gone, copying shows a toast, and the tests, typecheck and lint pass.

## As built

- **Design system.** `action-menu.tsx`: `ActionMenuDivider` (`{ divider: true }`) and `ActionMenuEntry` (item or divider) are exported; `ActionMenu` takes `readonly ActionMenuEntry[]`, and `ActionMenuItem` is unchanged, so the Users table, widgets, app shell, stories and the brochure preview typecheck as they were. The card's contents moved into an exported `ActionMenuList({ items, onSelect })` (a button per item, a `<div class="ds-action-menu__divider" role="separator">` per divider; items are keyed by label, dividers by position), which is how the tests see the markup of a menu that renders only when open. The arrow keys, Home and End still query `button:not(:disabled)`, so they skip the separator. `admin.css`: `.ds-action-menu` has `max-height: calc(100vh - 24px)` and `overflow-y: auto`, and `.ds-action-menu__divider` is a 1 px line; `theme.css`: the dark divider uses `--line`. Story **ActionMenu with divider** (Navigation) and `tests/action-menu.test.tsx` (4 tests).
- **`PortalShell`** wraps `AppShell` in `ToastProvider`.
- **`players-page.tsx`.** `playerMenuItems(player, tab, handlers)` (pure, exported) returns the entries; `handlers` is `{ open, copy, workflow }`. `columns` is now the exported `playerColumns(tab, handlers)` with seven columns (Player name, Window, Passport region, Passport country, Player position, Partners, Actions). The page builds the handlers: `open` is `window.open(url, "_blank", "noopener,noreferrer")`, `copy` is `navigator.clipboard.writeText` then `toast("<CV|Video|TM> link copied")` or `toast("Profile copied")`, and `toast("Could not copy", { tone: "error" })` when the write fails or there is no clipboard; `workflow` clears the notice and opens the existing confirm or reason dialog. `LinkPair`, `ProfileCopy`, `RowActions` and the icon `ROW_ACTIONS` are gone; the label and action list stays as `WORKFLOW_ITEMS`.
- **Tests.** `apps/portal/tests/players-menu.test.ts` (10 tests): items per tab, divider only with both groups, disabled link items without a URL (per link), the Open and Copy calls and their toast messages, Copy profile equal to `profileText`, the workflow calls, and the column headers plus the menu label. `e2e/80-approved-players.spec.ts` (read-only): no CV, Video, TM or Profile columns, the items and the separator of the first Active row, Copy profile (toast, clipboard text, toast gone, menu closed), Escape returns focus, and the Onboarding menu has no separator. It never clicks a workflow or Open item. Typecheck and lint only; it was not run (no Playwright against production).
- **Looked at** in Chromium through a throwaway Vite harness (the real `PlayersPage` and design system, `fetch` stubbed with fake players, removed afterwards) at 1440×900 and 390×844, light and dark: the menu with both groups and the divider, a row without links (six disabled items, Copy profile and the workflow enabled), the last row (the menu opens above it), each tab, the toast after a copy and the error toast with a blocked clipboard, End moving to Pause across the separator, Open calling `window.open` with `noopener,noreferrer`. In a 420 px high window the menu is capped to the room and scrolls.

**Deviations from the plan**

- `ActionMenu` positioning also sets an inline `max-height` to the room on the side it opens (at least 120 px), so a card taller than the window scrolls instead of running off it; the CSS `max-height` alone only covers the window height.
- Dark theme: a disabled menu item was not dimmed (the dark text colour rule beat the disabled colour), which the disabled link items made visible; `theme.css` now dims disabled items in dark (`--muted`, 60 % opacity). This also fixes the disabled "View proof of payment" in Player Approvals.
- `.ds-icon-pair` is removed (nothing used it). `.ds-icon-action` and its dark rules stay: they are the table icon-button style of the design system, kept with `IconButton` and `IconLink` as planned, although no screen uses the class now.
- `columns` was renamed `playerColumns` and exported, so tests can reach it.

## Decisions (made 28 Oct 2026)

| Question | Decision | Why |
|---|---|---|
| Menu layout | **Grouped, all items**: links, a divider, then workflow | Keeps every function (including single-link copy) and separates safe actions from ones that change the player |
| Copy feedback | **Toast message** (chosen over the recommended notice above the table) | Visible wherever the row is on screen; reusable by other pages. Needs the new floating toast |
| Missing link | Open and Copy items disabled (not hidden) | Same as the icons today; every menu keeps its shape |

## To confirm

- Nothing open.
