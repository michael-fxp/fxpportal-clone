# Component brochure: progress and evidence

Spec: `docs/6-delivery-planning/0014_reusable_components_brochure.md` (current version: compare `preview/dashboard.html` with `preview/index.html`, add every reusable dashboard component missing from the index, keep one long scrollable brochure).

Status: **complete for the scope in the current spec.** Every component imported by `preview/dashboard.tsx` is rendered in the index. Not committed. No deployment.

## Preview

- Local (design system package): `pnpm run preview` from `apps/shared/design-system` starts Vite at `http://127.0.0.1:4173/` (the index). Verified in the OpenBot browser.
- Static build for the public preview: `preview/dist/` rebuilt with `vite build`. Served locally on `http://127.0.0.1:4175/index.html` (also `localhost` and `[::1]`, HTTP 200).
- Public tunnel URL: `https://complement-customized-numerical-documents.trycloudflare.com/index.html`. **Not verified from this sandbox:** the hostname does not resolve from here (curl fails before connecting). The previous 530 response meant the origin on 4175 was down; the origin is now up. Confirm from outside the sandbox.
- `dashboard.html` is kept as a separate gallery. It still renders (charts, map, KPI cards on the overview screen).

## Coverage mapping (dashboard components → index)

Source: the import list of `preview/dashboard.tsx` (45 components). Each is rendered as JSX in the index sources.

| Component | Index section | Example |
|---|---|---|
| AppShell, SidebarNav, SidebarUser, Navbar, SidebarToggle, ThemeSelector | Shell (existing `#app-shell`) | Existing shell demo; the shell now uses `contentTag="div"` so it nests in the page |
| SearchField | Search (existing `#search`) | Existing search demo |
| DashboardHeader, Panel, BarList, Metric, StatusChip, StatCard, StatGrid | Shell (existing) | Existing shell demo |
| Breadcrumbs | Dashboard layout (`#layout`) | Path with links; second path with its own label |
| KpiCard, KpiRow | KPI cards (`#kpi`) | Row of four with tints and deltas; linked card |
| LineChart, BarChart, DonutChart, ChartFigure, ChartLegend | Charts (`#charts`) | Line, grouped, stacked, highlighted bar, donut, legend alone; Ready / Loading / Empty / Error chooser |
| WorldMap (markerPosition helper) | Location map (`#map`) | Selectable bubbles; empty and loading via the same chooser |
| ProjectCard, Avatar, AvatarGroup, CardGrid | Project cards and avatars (`#projects`) | Four projects; avatar sizes and tones; group with overflow and empty group |
| KanbanBoard, KanbanColumn, TaskCard, moveCard | Kanban (`#kanban`) | Board with move buttons, drag and reset; empty column |
| Tabs | Tabs (`#tabs`) | Three tabs with linked panel and empty budget panel |
| ProfileSummary, PromoCard, PromoArtwork | Profile and promo (`#profile`) | Summary with edit; promo with artwork and request state; promo without artwork |
| RightRail, RailSection, NotificationList, ActivityList, ContactList | Right rail (`#rail`) | Rail with three lists; empty lists with messages |
| DashboardLayout | Dashboard layout (`#layout`) | Main column with cards and rail |
| DeliveryList, ActionMenu, StatusChip | Delivery and row menu (`#delivery`) | Menu commands change status; empty list; standalone action menu |
| Switch, SegmentedControl, ConnectedAccounts, StatBand | Switches and connected accounts (`#controls`) | Switch on/off/disabled; segmented choice with disabled; connected accounts; stat band |
| FileList, FileUploadCard, UploadDropzone, DatedActivity | Files, upload and dated activity (`#files`) | File list; empty list; upload with success message; dated activity with an empty day |
| Alert, EmptyState, LoadingState, ErrorState, Button (loading), RecordDataTable | Feedback and data states (`#states`) | Alert tones; empty, loading, error panels; button loading; table in loading, empty and error states with retry |
| Modal, ModalFooter, Field | Existing Modal (`#modal`) and onboarding fields | Existing modal with form; the dashboard form pattern is the same Modal + ModalFooter |
| Icon | Used by every section through the shared component | — |

Helpers in the dashboard file (`useTableState`, `FormModal`, `Screen`) are gallery code, not shared components. Their behaviour is covered by the components above.

Existing index examples are preserved and unchanged in content: Data table, Search, Modal, Tooltip, App shell, and the onboarding design system (palette, buttons, dropdowns, selection, checkbox, upload, phone, choices, wizard, review cards).

## Anchor navigation

A sticky bar under the header links to: Shell, Tables, Search, Modal, Tooltip, KPI, Charts, Map, Projects, Kanban, Tabs, Profile, Rail, Layout, Delivery, Controls, Files, States, Onboarding, Palette, Buttons, Dropdowns, Checkbox, Upload, Wizard. It includes a theme selector (Light / Dark / System). Each new section has a heading, a one-line summary, and the component names as chips.

## Files changed in this task

Design system (`apps/shared/design-system`):

- `preview/main.tsx`: anchor bar, section ids on existing examples, new sections inserted before the onboarding design system, page element is `main`.
- `preview/brochure-kit.tsx` (new): `BrochureSection`, `Example`, `ExampleGrid`, `StateChooser`, `chartStateFor`.
- `preview/brochure-dashboard.tsx` (new): KPI, charts, map, projects and avatars, kanban, tabs, profile and promo.
- `preview/brochure-dashboard-lists.tsx` (new): rail, layout and breadcrumbs, delivery, controls, files, states.
- `preview/page.css`: brochure layout, section titles, dark-theme fixes for the palette and data table statuses, light contrast fixes.
- `preview/shell-demo.tsx`: shell content as `div` (demo inside the page).
- `preview/data-table-demo.tsx`: status colours from CSS, not inline.
- Shared components:
  - `charts.tsx`: `ChartState` (loading, empty, error with retry) on `ChartFigure`, `LineChart`, `BarChart`, `DonutChart`; label thinning for crowded axes.
  - `world-map.tsx`: `state` prop.
  - `widgets.tsx`: `DeliveryList` and `FileList` empty messages; `PromoCard` heading id from `useId`.
  - `people.tsx`: `NotificationList`, `ActivityList`, `ContactList` empty messages; `RightRail` label; `RailSection` without a duplicate landmark name; `ProfileSummary` heading id from `useId`.
  - `feedback.tsx`: `Alert` tone `success`.
  - `navbar.tsx`: `Breadcrumbs` label.
  - `app-shell.tsx`: `contentTag` option (default `main`); account button name includes visible text.
  - `wizard.tsx`: scrollable steps are keyboard reachable.
  - `phone-field.tsx`: country button name matches visible text.
  - `upload-dropzone.tsx`: file-aware messages when `accept="*/*"`.
  - `styles/widgets.css`: chart status, rail empty text, success alert, comparison colours.
  - `styles/theme.css`: dark surfaces for onboarding controls; light contrast for status and empty text.
- `tests/interactions.test.tsx`: 4 new tests (17 in total).

Existing dirty Snow UI changes were preserved. No commit, no deployment, no email, no production change.

## Checks

| Check | Command or method | Result |
|---|---|---|
| Typecheck (design system) | `./node_modules/.bin/tsc -p tsconfig.json --noEmit` | exit 0 |
| Tests (design system) | `tsx --test tests/*.test.tsx` | 17 pass, 0 fail |
| Build (preview + dist) | `vite build` | `index.html` and `dashboard.html` emitted |
| Portal typecheck | `tsc --noEmit` in `apps/portal` | exit 0 |
| Portal lint | `eslint src tests scripts --max-warnings=0` | exit 0 |
| Portal tests | `tsx --test tests/*.test.ts` | 37 pass, 0 fail |
| Anchor coverage | script: each dashboard import is rendered in index sources | 0 missing |
| Interactions (OpenBot browser) | evaluate scripts | see below |
| Accessibility (axe-core 4.14.0 in OpenBot browser) | injected for the run and removed | see below |
| Responsive / themes (OpenBot browser) | set_environment: 1185 px and 390 px, light and dark | no page overflow in any combination |

Interactions verified in the OpenBot browser:

- Chart states: Loading (5 charts show a status and hide the table toggle), Empty (message), Error (alert with Try again; Try again returns to Ready).
- Map: selecting Sydney sets `aria-pressed` and the bubble tooltip shows its value.
- Tabs: ArrowRight moves selection to Targets and focus with it; End moves to Budget; the panel is linked to its tab.
- Switch: Email digests toggles off; its note updates.
- Rail: choosing Drew Cano updates the status line.
- Segmented control: Tab moves between options (keyboard note in the section corrected to match).
- Kanban: the move button moves Meeting with customer to In progress (counts 3/2/2/1/0 → 2/3/2/1/0); the live region announces it.
- Delivery menu: "Mark as delivered" changes the status to Approved and updates the message.
- Promo: Try now changes to Requested and is disabled.
- Dated activity: an empty day shows "Nothing planned for this day."
- Upload: a chosen file, then Upload, shows "1 file ready. Nothing was sent." (success alert).
- Native drag-and-drop was not re-run on the brochure this round: the OpenBot drag tool could not resolve the brochure's card elements. Native drag was verified earlier on the same component in the Snow gallery, and the move buttons are verified here.

Accessibility (axe-core, OpenBot browser):

| Combination | Violations after fixes |
|---|---|
| Dark, desktop 1185 px | 0 |
| Light, desktop 1185 px | 0 |
| Dark, mobile 390 px | 0 |
| Light, mobile 390 px | 0 |

Issues found by axe and fixed in this task: duplicate landmark names (rail, breadcrumbs, cards), duplicate heading ids in `PromoCard` and `ProfileSummary`, nested `main` (demo shell), unlabelled action menu trigger, phone country button name, scrollable regions without focus, and many dark-theme and light-theme text contrast failures in the onboarding examples and table status text.

## Known limits

- The public tunnel URL could not be verified from this sandbox (see Preview).
- Native drag-and-drop on the brochure's Kanban was not re-verified this round (see Interactions).
- Dark-theme colours for the onboarding preview are patched in shared CSS, not redesigned; the onboarding design itself is light-first.
- The brochure is one long page by design (about 21,000 px tall at 1185 px width). The anchor bar is the navigation.
- No real uploads, sends, sign-in, saving or invitations: all demo actions update local state only.
- The Snow UI examples in this brochure use reconstructed components, not extracted Snow code (unchanged from the earlier report).

## Next commands

```sh
cd apps/shared/design-system
pnpm run preview                       # http://127.0.0.1:4173/ (index brochure)
./node_modules/.bin/tsc -p tsconfig.json --noEmit
./node_modules/.bin/tsx --test tests/*.test.tsx
./node_modules/.bin/vite build         # refresh preview/dist
python3 -m http.server 4175 --bind :: --directory preview/dist   # public origin (if not already running)
```
