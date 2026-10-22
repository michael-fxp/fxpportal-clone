# Snow UI component extraction: progress

## Scheduled stop — 2026-10-22 02:30 Asia/Manila

- Stopped per this routine run's explicit instruction. This run occurred before the original 05:13 deadline; work will not resume. Developer and QA were both idle with no queued messages, so no interruption was needed. No related waits were opened by Supervisor.
- Completed: reusable screenshot-based charts, KPI/project/profile cards, dashboard layouts and rail, Kanban, world map, delivery/file/account/activity widgets, promo artwork, and six gallery screens using FutxPerform light/dark tokens. Demo actions use local state; no backend sends or uploads.
- Recorded checks: design-system typecheck/build, 13 component tests, portal typecheck/lint and 37 portal tests passed. Developer recorded zero axe violations across six screens in light/dark desktop/mobile and inspected chart keyboard/tooltips. These checks were read from the report, not rerun at stop; independent QA review remains outstanding.
- Remaining: two axe incomplete findings per screen need human review; touch uses Kanban move buttons; map has no zoom/pan or boundaries; monogram logos, CSS promo artwork and labeled placeholder tabs remain. Existing table toolbar/pagination layout limitations are documented below. Changes are uncommitted.
- Process check: no Vite gallery process found. Existing portal development processes remain running: dotenvx PID 99744, Next dev PID 99750, next-server PID 99756, and workerd PID 99865. They were left running because ownership by this Snow UI task was not established; no production process was changed.
- No deployment, external email or production change was performed. Next commands below are for a future user-authorized task only.

Status: **reusable components and gallery complete for the screenshot's patterns; checked locally. Not reviewed by QA. Not committed.**

Source: the reference screenshot only (`/Users/dev/OpenBot/Shared/Transfers/094ba819-b4a6-4d24-95ea-dbcff0fec860/image.png`). No Snow UI source was provided, so every component is reconstructed from the image. Nothing here is a code extraction from Snow UI.

Package: `apps/shared/design-system` (`@fxp/design-system`). Gallery: `preview/dashboard.html`, served by `vite --host 127.0.0.1 --port 4173` from the package.

## Scope split: reusable UI demo vs out-of-scope integration

| Kind | In this work | Examples |
|---|---|---|
| Reusable UI, shipped as components | Yes | Charts, cards, boards, lists, map, upload zone, profile, rail |
| Demo behaviour in the gallery (local state only) | Yes, labelled "Sample data" and reported in the page's status line | Add user, add target, add order, edit profile, delivery menu, promo request, file list, search navigation |
| Backend integration (no network, storage or sending) | **No** | Real uploads, saving edits, inviting users, sending the promo, sign-in, sign-out, account settings, delivery records |

Every demo action updates only in-memory React state. The gallery's status line says what changed, and the page says "Nothing was uploaded" or "No invitation was sent" where that applies.

## Colour

FutxPerform tokens are used throughout. Snow's blue, purple and green accents map to chart slots:

| Slot | Light | Dark | Use |
|---|---|---|---|
| `--chart-1` | `#916b1a` (deep gold) | `#a87d22` | primary series, map bubbles |
| `--chart-2` | `#2f6fd0` | `#4f8fe0` | second series |
| `--chart-3` | `#1f9d57` | `#249b5e` | third series |
| `--chart-4` | `#7c5cc4` | `#8a72d8` | fourth series |
| `--chart-muted` | `#7b8494` (3.8:1 on white) | `#7a8494` (4.2:1 on the dark surface) | comparison series (dashed) |

Validated with the bundled `dataviz` skill's `scripts/validate_palette.js` (mise node 22.23.3). Light `#916b1a,#2f6fd0,#1f9d57,#7c5cc4` and dark `#a87d22,#4f8fe0,#249b5e,#8a72d8` pass all checks: lightness band, chroma floor, CVD separation, normal-vision floor and contrast. The brand gold `#cda249` was rejected (2.31:1 on the light surface).

Light text colours were darkened where axe reported AA failures (see Accessibility below). Dark theme keeps its own tokens from `theme.css`.

## Component inventory

Numbers follow the screenshot, top-left to bottom-right.

| Pattern in screenshot | Component | File | Status |
|---|---|---|---|
| Sidebar: Favorites, Dashboards, Pages groups, active item, account footer | `AppShell`, `SidebarNav`, `SidebarUser` | existing | reused (gallery adds Favorites group) |
| Header: sidebar toggle, breadcrumbs, search with shortcut, theme | `Navbar`, `SidebarToggle`, `Breadcrumbs`, `SearchField`, `ThemeSelector` | existing | reused; search results navigate |
| Right rail: notifications, activities, contacts with presence | `RightRail`, `RailSection`, `NotificationList`, `ActivityList`, `ContactList` | `people.tsx` | new |
| Metric cards with delta and accent tint | `KpiCard`, `KpiRow` | `widgets.tsx` | new |
| Line chart, current vs previous period | `LineChart` | `charts.tsx` | new |
| Grouped bars (projections vs actuals) | `BarChart` | `charts.tsx` | new |
| Stacked bars (agents / clients) | `BarChart stacked` | `charts.tsx` | new |
| Highlighted single series (tasks overview, traffic by device) | `BarChart highlight` | `charts.tsx` | new |
| Donut with legend (total sales, project status) | `DonutChart` | `charts.tsx` | new |
| Revenue by location: land map with bubbles and list | `WorldMap` | `world-map.tsx`, `data/world-map.ts` | new |
| Top selling products, stock report, tasks, order list (sort, select, paginate) | `RecordDataTable` | existing | reused |
| Project cards with progress and team | `ProjectCard`, `AvatarGroup` | `widgets.tsx`, `people.tsx` | new |
| Kanban board, columns and task cards (drag, keyboard moves) | `KanbanBoard`, `KanbanColumn`, `TaskCard`, `moveCard` | `kanban.tsx` | new |
| Tabs with Add buttons | `Tabs` (roving focus, arrow/Home/End), `Button` | existing | reused |
| Profile summary with completion meter and stats | `ProfileSummary` | `people.tsx` | new |
| Promo card with illustration and actions | `PromoCard`, `PromoArtwork` | `widgets.tsx` | new (artwork is CSS shapes and Phosphor icons) |
| Product delivery list with status and row menu | `DeliveryList`, `ActionMenu`, `StatusChip` | `widgets.tsx` | new |
| Connected accounts with toggles and notice | `ConnectedAccounts`, `Switch` | `widgets.tsx` | new |
| Latest files list and upload drop zone | `FileList`, `FileUploadCard`, `UploadDropzone` | `widgets.tsx` | new; dropzone accepts `*/*` |
| Dated activity: week strip and day events | `DatedActivity` | `widgets.tsx` | new |
| Sign-in stat band (user, admin, failed attempts) | `StatBand`, `SegmentedControl` | `widgets.tsx` | new |
| Status badges and avatar groups | `StatusChip`, `Avatar`, `AvatarGroup` | existing / `people.tsx` | reused / new |
| Page layout with rail | `DashboardLayout`, `CardGrid`, `DashboardHeader` | `widgets.tsx` | new |

Icons are Phosphor only, added to `src/components/icons.tsx` by name and rendered with `<Icon name="..." />`. Brand marks are monograms (AGENTS.md: brand logos stay as supplied by their owners; none were supplied).

## Props and usage (new since last report)

- `WorldMap({ title, description?, markers, valueFormat?, tooltipValue?, onSelect?, selectedId? })`. Marker: `{ id, label, latitude, longitude, value, tone? }`. Bubbles are buttons (keyboard focusable), show their value on hover or focus, and the table view lists the same figures. `markerPosition(lat, lon)` returns the map percentage. Outline data is generated by `scripts/generate-world-map.mjs` from `world-atlas@2.0.2` `land-110m` (Natural Earth, public domain). Antarctica is dropped.
- `PromoArtwork({ primary?, secondary? })`. Demo artwork for `PromoCard`'s `illustration` slot. Replace with real product art when it exists.
- `KanbanBoard` drag: native HTML5 drag and drop between columns. Dragged cards show `is-dragging`, the target column highlights, and a live region announces every move (drag or button). Escape cancels in the browser's native drag.
- `FileUploadCard({ ..., onUpload? })` reports chosen files through `onUpload`. Nothing is sent.
- `UploadDropzone` with `accept="*/*"` skips the image-only checks and shows file names for non-images. Size and count limits still apply.

## Verified checks

| Check | Command | Result |
|---|---|---|
| Design system typecheck (lint is the same script) | `./node_modules/.bin/tsc -p tsconfig.json --noEmit` in `apps/shared/design-system` | exit 0 |
| Design system regression tests | `./node_modules/.bin/tsx --test tests/*.test.tsx` (`pnpm test` in the package) | 13 pass, 0 fail |
| Gallery build | `vite build` in `apps/shared/design-system` | `dashboard.html` emitted |
| Portal typecheck | `tsc --noEmit` in `apps/portal` | exit 0 |
| Portal lint | `eslint src tests scripts --max-warnings=0` in `apps/portal` | exit 0 |
| Portal tests | `tsx --test tests/*.test.ts` in `apps/portal` | 37 pass, 0 fail |

Commands ran via `/Users/dev/.local/bin/mise exec node@22.23.3 --`. The root `pnpm` script was not used because corepack did not finish in this environment.

The regression file (`tests/interactions.test.tsx`) covers the sidebar account button name (visible initials, name and role), and: `moveCard` (move, input not mutated, unknown card), keyboard model for charts (`nextActive`), tab wrap-around (`tabTarget`), axis ticks (`niceTicks`), map projection (`markerPosition`), draggable and read-only kanban markup, chart keyboard group and table toggle, single-series legend rule, donut image label with shares, and map bubble labels.

## Browser checks (OpenBot browser only)

Driven with `openbot_browser` evaluate, screenshot, drag and set_environment. Playwright and other browser drivers were not used.

- **Six screens at desktop (1185 px) and mobile (375 px), light and dark:** no page-level horizontal overflow on any screen in any of the four combinations. Mobile overflow came from absolute screen-reader text inside the kanban board, the rail grid, and the navbar; all fixed.
- **Native drag and drop (`openbot_browser.drag`):** "Meeting with customer" dragged from Yet to start to In progress. Column counts changed 3/2/2 → 2/3/2 and the live region read "Moved Meeting with customer to In progress."
- **Keyboard move buttons:** "Move Branding Logo to In progress" → counts 3/2/2 → 3/3/1, announced in the live region.
- **Charts keyboard:** on the revenue chart, ArrowRight twice reaches Feb; End reaches Jun; Escape clears. "Show as table" toggles a table with the same values.
- **Tabs:** ArrowRight moves selection and focus from Targets to Budget.
- **Demo actions, each with observable state:**
  - Add user: dialog, empty name blocked by native validation, Ava Reyes added (team count 4 → 5, status line updated).
  - Edit profile: name changes to Sam Lee in the summary.
  - Promo "Try now": button changes to "Requested" and is disabled.
  - Delivery menu: "Cancel delivery" sets the row to Cancelled.
  - Connected account switch: status line reports Slack connected.
  - Add order: row #CM9815 added at the top, Pending.
  - Upload: after choosing a file and pressing Upload, the file appears as pending and the status line says nothing was uploaded.
  - Map: selecting London highlights it, and the status line reads "London selected: $48K revenue."
  - Search "proj" → Projects; the screen switches to Projects.
- **Layout bugs found and fixed during checks:** KPI wrapping, board and tabs overlapping the rail, tooltip covering the chart header, grouped bars floating off the baseline, card grid wider than a phone, contact avatars stretched into ovals, promo artwork cramped.

## Accessibility

axe-core 4.14.0 ran inside the OpenBot browser on all six screens, in light and dark, at desktop (1185 px) and mobile (375 px). The script was injected for each run and removed afterwards.

**Final result (this round): zero axe violations in all four combinations.** Each combination also had no page-level horizontal overflow.

| Combination | Violations | Page overflow |
|---|---|---|
| Light, desktop | 0 on all six screens | none |
| Light, mobile (390 px) | 0 on all six screens | none |
| Dark, desktop | 0 on all six screens | none |
| Dark, mobile (390 px) | 0 on all six screens | none |

What changed in this round:

- **Sidebar account button (`label-content-name-mismatch`) fixed.** The accessible name now contains the visible text: "JE Jordan Ellis Developer, account menu". Two things were needed. The name and role are separated by a text node (before, they joined as "Jordan EllisDeveloper"), and the visible initials are included in the name. The consumer API is unchanged, and the regression test covers the name. The fix is in the shared `SidebarUser`, so the portal's account button gets the same name.
- **Comparison series contrast raised.** The light comparison series was 2.5:1 on white, below the 3:1 required for graphical objects. Light is now 3.8:1 and dark is 4.2:1.

Earlier rounds fixed the colour and heading findings listed in the previous report.

Incomplete results (axe needs a human check, not a failure): 2 per screen. These are gradient and overlay backgrounds.

## Chart tooltips (dark theme, individually inspected)

Inspected the revenue line chart and the projections bar chart by keyboard in dark theme, at desktop and mobile.

- **Contrast:** tooltip text is at least 10.8:1 against the tooltip surface. Axis labels are 7.1:1.
- **Occlusion (fixed):** the old tooltip sat on top of the point it described, so the Feb point on the revenue line was hidden. Tooltips now sit beside the active point (right of it in the left half of the plot, left of it in the right half). Checked: the active point and active bar are not covered.
- **Series colour (fixed):** the dark comparison series (`#6b7585`) was 3.4:1. It is now 4.2:1.

No other dark tooltip issues were found. The table view is the fallback for values.

## Gaps

- **Revenue by location:** the map is a generated land outline. Real boundaries, zoom and pan are not included.
- **Promo artwork:** CSS and icon composition, not a designed illustration.
- **Brand logos:** monograms only.
- **Placeholder tabs:** Overview, Budget, Users, Files, Activity and Settings in Targets show an explicit empty state. Only Targets is a working board.
- **Not in the screenshot's scope:** the "Explore more pages" button, and the "Recently" sidebar tab.
- **Table toolbar:** the shared `RecordDataTable` shows a bare sort icon when it has no search, filters or add. Pre-existing; not changed.
- **Pagination button width:** the shared pagination control renders the current page button wide in the Overview table. Pre-existing; not changed.
- **Touch drag:** Kanban drag uses native drag and drop, which is not available on most touch devices. Touch users have the move buttons.
- **Backend:** no real uploads, saving, invitations, sending, sign-in or sign-out. Out of scope.

## Next commands

```sh
cd apps/shared/design-system
/Users/dev/.local/bin/mise exec node@22.23.3 -- ./node_modules/.bin/tsc -p tsconfig.json --noEmit
/Users/dev/.local/bin/mise exec node@22.23.3 -- ./node_modules/.bin/tsx --test tests/*.test.tsx
/Users/dev/.local/bin/mise exec node@22.23.3 -- ./node_modules/.bin/vite --host 127.0.0.1 --port 4173
# open http://127.0.0.1:4173/dashboard.html#overview (also #projects, #board, #orders, #profile, #components)
# to regenerate the map outline: node scripts/generate-world-map.mjs <world-atlas>/land-110m.json
cd ../../portal
/Users/dev/.local/bin/mise exec node@22.23.3 -- ./node_modules/.bin/tsx --test tests/*.test.ts
```

Open items for QA: a designed promo illustration, and a decision on the shared table toolbar and pagination widths (pre-existing, not changed). Dark tooltips and the sidebar account name are now checked.
