# FUTXPERFORM design system

React and TypeScript components copied one to one from the **Design system** tab of `apps/admin/onboarding.html`: same class names, markup and light/gold styles. The package provides presentation and input behavior only. Keep GHL mappings, player positions, payment providers, draft persistence, submission and application rules in the consuming application.

## Gallery

Run `pnpm run preview` from the repository root or this package. The page at `preview/` is a React copy of the onboarding Design system tab (same sections, order and copy) plus the wizard and card components. It needs no build, credentials or environment file.

## Install and styles

Workspace dependency; React 19. Import the stylesheet once from the app's global CSS:

```css
@import "@fxp/design-system/styles.css";
```

`styles.css` bundles three layers: `base.css` (resets, focus, `p`/`h1`/`h2` defaults from the onboarding page), `onboarding.css` (the component styles, selectors unchanged) and `admin.css` (admin-only components). The layers are also exported individually as `@fxp/design-system/base.css` and `@fxp/design-system/onboarding.css`.

```tsx
import { Button, FormField, Input, PhoneField, UploadDropzone } from "@fxp/design-system";

<FormField label="Email address" required help="Use your login email">
  <Input name="email" type="email" autoComplete="email" />
</FormField>
<PhoneField name="whatsapp" label="WhatsApp number" defaultCountry="ph" />
<UploadDropzone label="Profile image" onChange={files => setFiles(files)} />
<Button>Save</Button>
```

Components that use state carry `"use client"`; `Button`, `Checkbox`, `Logo`, `Alert`, `Badge` and the wizard presentational pieces also work in server components.

## shadcn/ui under the hood

Interactive parts are built on [shadcn/ui](https://ui.shadcn.com) components (new-york-v4) in `src/components/ui/`, which wrap the Radix primitives from the `radix-ui` package: Button, Dialog, DropdownMenu, Select, Popover, Tooltip, Switch, Toggle, ToggleGroup, RadioGroup, Slider, Progress, Collapsible, Avatar, Label and Separator. They keep the Radix wiring and props but not the Tailwind classes or `data-slot` attributes: the look still comes from this package's stylesheets and the markup stays as it was. `cn()` there is `clsx` without `tailwind-merge`. Public components keep their own APIs; import from `@fxp/design-system`, not from `ui/`.

## Icons

Icons are [Phosphor](https://phosphoricons.com) only (`@phosphor-icons/react`). Use `<Icon name="..." size weight />`; to add one, import the Phosphor component in `src/components/icons.tsx` and give it a name in the map. Do not draw inline SVG icons. Brand logos in `src/data/channel-icons.ts` are the only other artwork.

## Components

- **Actions:** `Button` (`variant`: `primary` filled gold, `secondary` outlined neutral, `destructive` filled red, `clear` no fill or border until hover; `size`: `small`, `medium`, `large`; `icon`: a Phosphor icon name before the text; `loading`), `buttonClass` (the same classes for a link that must stay a link: `<Link className={buttonClass({ variant: "secondary" })} href="...">`), `IconButton`, `JoinedButtonGroup` (equal-width actions attached in one outlined box with dividers; none stays selected; each item takes optional `iconBefore` and `iconAfter`). `Button` submits its form unless you pass `type="button"`.
- **Fields:** `Field` (boxed input: `variant` stacked / inline / plain, `state` for specimens), `TextareaField` (counter; boxed by default, or `bare` for one bordered textarea with the counter right-aligned below it and no outer wrapper, plan 0047), `CompoundField` (joined inputs, optional trailing checkbox), `FormField` (wizard label, help and error around a bare `Input`, `Textarea`, `Select`, `Dropdown` or `PhoneField`), `Checkbox`.
- **Choices:** `Dropdown` (single-select on the shadcn Select over a hidden native select that carries the form value; arrow keys, type-to-select, Escape; check mark on the selected option, 2px between options), `SelectionDropdown` (radio menu, or `multiple` checkbox menu with chips and `maxSelections`, in a shadcn Popover); the open list of both is as wide as its field (never past the window less 12px each side, left edge on the field, pulled back into the window; plans 0045 and 0046), placed by Radix; the suggestion lists and the Action menu keep their own widths, `ButtonGroup` (pill radios with optional provider icon and link), `RadioGroup`/`ChoiceCard`/`MultiSelect`/`SearchableSelect` (compatibility wrappers over those).
- **Phone and files:** `PhoneField` (flags, searchable country codes, `validatePhone()`), `UploadDropzone` (drag and drop, previews, validation; selection is local, uploading is the consumer's job; `prompt` sets the wording, and `onReject` hands a refused file's reason to the form, for a notice under its button; `singleFileName` shows a non-image file's name once).
- **Wizard:** `WizardProgress`, `StepHeading`, `RepeatRow`, `ReviewCard`, `ContextCard`, `StatusPill`, `ChecklistRow`, `WizardActions`, `DraftStatus`, `GuideDialog`. `ProgressSteps`: read-only steps of a flow that spans several pages (centred markers on a dotted line, title and description under each; `current` is zero-based and `steps.length` means all complete; `error` marks the current stop as needing attention); stacks vertically below 760px.
- **Surfaces and navigation:** `Card`, `Tabs` (arrow/Home/End keys; `variant="underline"` is the flat, sideways-scrolling strip of a detail page, plan 0068), `DetailHeader`, `DetailHeaderMeta` and `DetailHeaderContact` (plan 0068: the dark header band of a detail page with back link, avatar, title, meta lines, badges and actions; dark in both themes through the `--hero-*` tokens in `detail.css`; plan 0080: `titleAs="h2"` for a page with its own h1, and `DetailHeaderContact` for an email and phone number as icon and value with labels for screen readers only, empty parts left out, long values wrapping; a wrapped line starts with no divider and no indent; plan 0088: the actions sit right after the name block, vertically centred, and still stack full width under 640px), `Divider` (plan 0088: a dotted `hr` between two different blocks in one `Card`), `Timeline` (plan 0068: dated rows with a status dot, description and relative time, newest first, with an empty text), `Progress`, `Logo`. Admin-only (reuse the palette, not part of onboarding): `Alert`, `Badge`, `DataTable`, `Pagination`, `EmptyState`, `LoadingState`, `ErrorState`, `Dialog`, `Drawer`, `ConfirmationDialog`. `Item` (plan 0036): an icon, a title, a short description and optional actions in a row, with `ItemGroup` (a list), `variant` default/outline/muted, `size` default/sm and a `tone` (neutral, info, success, warning, danger); no state, so it also works in server components. `ConfirmModal` takes `children` for structured content such as an `ItemGroup`. `Toast` (plan 0044): a dark pill with a filled green check or yellow warning icon, sizes `md` and `sm`; `ToastProvider` (mount once in the app shell) and `useToast()` show one at a time at the bottom centre (`toast("Copied")`, `toast("Could not copy", { tone: "error" })`), gone after 2.5 s (4 s for an error). The old `Toast` that only aliased `Alert` is removed. Used by the Approved Players Actions menu for copy messages.
- **Details beside a receipt:** `DetailColumns` (plan 0079: `children` left, `aside` right, stacking by the room available, with one space above, below and between).
- **Receipt:** `ReceiptSlip` (plans 0079 and 0080: a history as a plain `Card` with a centred title and a dashed line above a centred closing figure, flat with no border of its own inside another `Card`; `lines` carry a date, entry, note, hint, signed `amount`, status and action; a real table with visually hidden headers that fits a phone; `details` is a statement instead of a history, one label and value on each line, with `figure` per value; the slip's dates, amounts and closing figure are always monospace). **Figures:** `Figure` and `FigureText` set an amount, date, time, phone number or reference in the `--font-mono` system stack with tabular digits (class `fxp-figure`). **Flat variants (plan 0088):** `ReviewSections variant="flat"` and `DecisionHistory variant="flat"` are for use inside a `Card`: no box around each section or item, a dotted line between them, and a history item keeps its tone edge. The default (`boxed`) is unchanged. Figures are opt-in: `ReviewRow.figure` and `DecisionItem.figures` (the parts of the title and meta to mark), so other uses keep the body font. Names and emails stay in the body font.
- **Sign-in:** `AuthLayout` (framed full-page split screen: photo panel with brand, headline and feature cards on the left, light sign-in panel with a footnote on the right; optional background `image`), `AuthCard` (the sign-in card with eyebrow, title and description), `AuthForm`, `PasswordForm` (any form with a password field uses it or `AuthForm`: both always post, so a submit before hydration keeps the password out of the address), and `PasswordField` (labelled password input with show/hide; `defaultVisible` and `copyable` for a read-only value an admin can copy). Compose them with `Input` and `Button`; the screen carries its own styling, so the host page needs no extra CSS.
- **Row actions:** `ActionMenu` ("···" button opening a floating card of commands; `items` are `ActionMenuEntry`s: an item `{ label, onSelect, tone?, disabled? }` or a `{ divider: true }` line (`role="separator"`, plan 0044) between groups; arrow keys, Home/End move across the buttons only, Escape returns focus; the card scrolls when taller than the room; `ActionMenuList` is its contents, exported for tests), `SelectionDropdown` accepts `disabled` to lock a choice.
- **Filter controls:** `Switch`, `SegmentedControl` (one choice, styled like `JoinedButtonGroup` with a gold fill on the chosen button, click again to clear), `RangeSlider` (two handles that never cross), `TagInput` (free-text tags with suggestions; Enter or comma adds). `RecordDataTable` takes `onFilterClick` and `activeFilters` to open a modal from its filter button.
- **Tooltip:** `Tooltip` (wrap one control: `content`, optional `shortcut` text or `shortcutIcon`, `tone` dark or light, `placement` top or bottom; shows on hover and keyboard focus, Esc hides it, rendered in a portal so table scroll areas do not clip it, works on disabled buttons). Use it on icon-only buttons.
- **Modal:** `Modal` (shadcn Dialog: featured `icon` in a `tone` circle (brand, success, danger, info), `title`, `description`, body, `footer`; `size` md or lg; Esc, the ✕ button and a backdrop click call `onClose`; mount it only while needed) and `ModalFooter` (equal-width buttons; put it inside a `<form>` so submit works).
- **Search:** `SearchField` (pill search box: `variant` `filled` grey or `outline` white; hover, focus and disabled states; a clear button appears once there is text; a shortcut badge shows while empty. `shortcut` is a key such as "/" or "mod+k" for Cmd/Ctrl+K and focuses the field from anywhere; `onSubmit` fires on Enter; Escape clears, then leaves). Used by the navbar and `RecordDataTable`.
- **Navbar:** `Navbar` (leading controls and `Breadcrumbs` on the left, `search` and `actions` on the right), `Breadcrumbs` (`{ label, href? }` items, the last is the current page), `SearchField` goes in its `search` slot.
- **App shell and dashboard:** `AppShell` (collapsible sidebar plus page area; the collapse button is in the sidebar's brand row; a `SidebarNav` group with `pinned` sits at the bottom of the sidebar, an item with `nested` hangs from the item before it on a tree line, and a group with `collapsible` and a `title` is a toggle that hides or shows its items, open to start with and not remembered, and while closed it shows the total of its items' numeric badges (`closedBadgeTotal`; text badges are ignored); pass a `Navbar` as `navbar`; drawer below 900 px; the collapsed state is stored in the `fxp_sidebar` cookie, so pass it back as `defaultCollapsed`; `Link` takes your router's link component), `SidebarToggle` (for the navbar; opens the drawer and shows only below 900 px), `SidebarNav` (the `sidebar` prop) and `SidebarUser` (the `sidebarFooter` prop, pinned to the bottom) (groups of `{ label, icon, href, badge, disabled, hint, nested }`), `Icon`. Dashboard parts: `DashboardHeader`, `StatGrid` (`columns={4}` for four across), `StatCard` (optional `caption`, the small line under the number), `DashboardColumns`, `Panel`, `BarList`, `MetricGroup`/`Metric`, `PriorityDot`, `StatusChip`. `ActionMenu` also takes custom trigger content and `placement="start"`.

Controlled and uncontrolled use follow React conventions: pass `value` + `onChange`, or `defaultValue`.

## Accessibility and responsive behavior

Visible labels, native checkboxes, Radix (shadcn) primitives for dialogs, menus, selects, popovers, tooltips, radios, switches, toggles, sliders and progress bars, `role` attributes on listboxes and tabs, visible focus rings, `prefers-reduced-motion` honored. Layouts reflow at 760 px and 540 px as on the onboarding page.

## Notes and limits

- In dark mode every popup menu (`Dropdown`, `SelectionDropdown`, `ActionMenu`, tag suggestions, `SearchField` results, `EmailLookupField` matches) uses `--menu-surface` (`#262626`), above the card it opens over, and its hover, keyboard highlight and active suggestion use `--menu-hover` (`#333333`) (plans 0045 and 0046; values updated for the neutral dark palette); the selected row keeps `--gold-surface`. Light is unchanged.
- The stylesheet is the onboarding cascade carried over as-is (dark-theme rules overridden by the final light theme), so computed styles match the page exactly. Dead overrides remain; trim them only with a visual comparison.
- Player positions, payment channels and country lists for a specific form belong to the app. The gallery's samples live in `preview/`.
- Country data: intl-tel-input v25.3.1 (MIT). Payment and action icons: see the attribution comments in `src/data/channel-icons.ts`.
- The earlier `fxp-*` classes for buttons, fields, choices and phone input are gone. `PhoneInput` is kept as an alias of `PhoneField`; its extra props go to the national-number input.

## RecordDataTable

Use `RecordDataTable<T>` for data-driven tables; the existing children-based `DataTable` is retained for compatibility. Import `DataTableColumn<T>` and `TableSort` for typed configuration. Each column supplies a stable `key`, `header`, `render(row)` and optional `sortable`. Supply `rows`, `rowKey` and an accessible `label`. The rows-per-page custom dropdown is visible while loading and whenever there is more than one page or the records exceed the smallest page size; with everything on one page that fits the smallest size, it and "Page 1 of 1" are left out. Pass required `pageSize` and `onPageSizeChange`; apply the size to fetched/sliced data and reset to page 1 when it changes. Default choices: 10, 20, 25, 50, 100; override with `pageSizeOptions`. The page buttons are left out when there is only one page. `stackOnMobile` shows each row as a card of header and value pairs under 640px (the first column is the card's title) and puts the search on its own row; the table is unchanged above that width. Card mode has no row selection or sorting controls; use the table for those.

`SuggestionChips` is a row of pill buttons that fill a field with a common answer (each `{ label, text }`: a short label fills the full text; `applySuggestion` replaces an empty or chip-only field and appends on a new line otherwise); `ReasonModal` takes `help` (visible guidance under the label) and `suggestions` (chips that fill the editable note). `NotFoundPanel` is the branded 404 body for a Next `not-found.tsx`, server-safe.

Search (`search`, `onSearchChange`), sorting (`sort`, `onSortChange`) and pagination (`page`, `pages`, `onPageChange`, `total`) are controlled: consumers fetch or transform data. Optional `filters` expand from the toolbar; `onAdd` and `addLabel` configure its add action. Selection is optional (`selectable`) and can be controlled through `selectedKeys`/`onSelectionChange`; select-all affects only the current page. `rowActions` accepts links/buttons. `loading`, `error`, `onRetry` and `emptyMessage` handle request states. Ctrl/Cmd+K focuses search. Tables scroll horizontally on small screens. An interactive Orders example is included in `pnpm run preview`.

## Themes

`ThemeProvider` and `ThemeSelector` provide Light, Dark, and System preferences. Wrap the app in the provider with its cookie-derived `initialPreference`. On the server, use `themePreference`, `THEME_COOKIE`, and `THEME_INIT_SCRIPT` to set root `data-theme-preference` / `data-theme` and resolve System in the head before paint. Shared semantic colors and dark overrides live in `styles/theme.css`. The gallery includes a theme selector; gold accents and supplied brand logos are preserved.

## Dashboard widgets

Reusable dashboard components reconstructed from the Snow UI reference screenshot (no Snow UI source code was used). Each is typed and exported from `@fxp/design-system`. Props and usage are listed in `docs/6-delivery-planning/SNOW_UI_PROGRESS.md`.

- **Charts** (`charts.tsx`): `LineChart`, `BarChart` (grouped or `stacked`, `highlight`), `DonutChart`, plus `ChartFigure`, `ChartLegend`. Every chart has a legend for two or more series, hover and keyboard tooltips, and a "Show as table" view. Colours come from `--chart-1` to `--chart-4` and `--chart-muted` in `styles/widgets.css`.
- **Metrics and cards** (`widgets.tsx`): `KpiCard`, `KpiRow`, `ProjectCard`, `PromoCard`, `StatBand`, `CardGrid`, `DashboardLayout`.
- **Lists and forms** (`widgets.tsx`): `ConnectedAccounts` (uses `Switch`), `DeliveryList`, `FileList`, `FileUploadCard` (uses `UploadDropzone`), `DatedActivity`.
- **People** (`people.tsx`): `Avatar`, `AvatarGroup`, `ProfileSummary`, `RightRail`, `RailSection`, `NotificationList`, `ActivityList`, `ContactList`.
- **Boards** (`kanban.tsx`, on the shadcn-style primitives in `ui/kanban.tsx`, which use dnd-kit): `KanbanBoard`, `KanbanColumn`, `TaskCard`, `TaskCardFace`, `moveCard`, `orderColumns`, `useBoardArrangement`. After the shadcn registry Kanban.
  - `onMove(cardId, columnId, index)` lets cards move within and across columns; `onColumnsReorder(ids)` lets columns move by the handle in their head; `canMove(cardId, from, to)` limits where a card may go, and a refused column says so while the card is over it.
  - Pointer: the whole card drags, except from its links, fields and buttons; a copy follows the pointer and the card's place shows faded. Touch: a short press starts the drag, so a swipe still scrolls the board.
  - Keyboard: focus a handle, Space or Enter picks up, arrows move (up and down within a column, left and right across, skipping refused columns), Space or Enter drops, Escape or Tab cancels. Every step is announced in the board's live region.
  - `useBoardArrangement(key)` keeps one viewer's column and card order in their browser, for boards whose data comes from a server.
- **Existing primitives reused:** `AppShell`, `SidebarNav`, `Navbar`, `Breadcrumbs`, `SearchField`, `Tabs`, `SegmentedControl`, `RecordDataTable`, `StatusChip`, `DashboardHeader`, `Panel`, `BarList`, `Switch`, `UploadDropzone`, `ActionMenu`, `Button`.

Gallery: `preview/dashboard.html` (Vite entry, served at `/dashboard.html`). It is composed from the components above with sample data in `preview/dashboard-fixtures.ts`. Screens are `#overview`, `#projects`, `#board`, `#orders`, `#profile` and `#components`.
