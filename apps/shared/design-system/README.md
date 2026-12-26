# FutXPerform Design System

Shared React 19 and TypeScript UI for FutXPerform. Components handle presentation and input behavior. Application rules, GHL mappings, persistence, uploads and submissions belong in consuming apps.

## Setup and preview

Install workspace dependencies with `pnpm install --frozen-lockfile` at the repository root.

```sh
pnpm preview                                  # component gallery
pnpm --filter @fxp/design-system storybook     # Storybook on port 6006
pnpm --filter @fxp/design-system build:preview # build both previews
```

The gallery needs no credentials or environment file. Dashboard examples are at `/dashboard.html`, using sample data from [`preview/dashboard-fixtures.ts`](preview/dashboard-fixtures.ts).

## Usage

Add `@fxp/design-system` as a workspace dependency and import its stylesheet once in the app's global CSS:

```css
@import "@fxp/design-system/styles.css";
```

```tsx
import { Button, FormField, Input } from "@fxp/design-system";

<FormField label="Email address" required>
  <Input name="email" type="email" autoComplete="email" />
</FormField>
<Button type="submit">Save</Button>
```

- Import public components from the package root. Internal `src/components/ui/` primitives are not the public API.
- Use `value` + `onChange` for controlled inputs, or `defaultValue` for uncontrolled inputs.
- `Button` submits its form by default. Use `type="button"` for other actions. Use `buttonClass()` to style a link without changing its semantics.
- Stateful components declare `"use client"`. Presentational components can be server-safe. Check the component source when composing server/client boundaries.
- `UploadDropzone` selects and validates local files. The app performs the upload and handles `onReject` errors.
- Password forms must use `AuthForm` or `PasswordForm`, which POST even before hydration.

Exports: [components](src/index.ts), [phone helpers](src/phone.ts), [tokens](src/tokens/index.ts). The full stylesheet includes base, onboarding and admin styles. `base.css`, `onboarding.css` and the generated `auth-bundle.css` are also exported separately.

## Component guide

| Area | Main components |
| --- | --- |
| Actions | `Button`, `IconButton`, `ButtonGroup`, `JoinedButtonGroup`, `ActionMenu` |
| Fields | `Input`, `Textarea`, `Field`, `FormField`, `TextareaField`, `CompoundField`, `Checkbox`, `PhoneField`, `UploadDropzone` |
| Choices and filters | `Dropdown`, `SelectionDropdown`, `ChoiceGroup`, `Switch`, `SegmentedControl`, `RangeSlider`, `TagInput`, `SearchField` |
| Navigation and layout | `AppShell`, `SidebarNav`, `SidebarUser`, `Navbar`, `Breadcrumbs`, `Tabs`, `Card`, `DetailHeader`, `DetailColumns`, `Divider` |
| Forms and flows | `WizardProgress`, `ProgressSteps`, `ReviewCard`, `ReviewSections`, `DecisionHistory`, `SuggestionChips` |
| Feedback and dialogs | `Alert`, `Badge`, `Tooltip`, `Modal`, `ModalFooter`, `ModalSection`, `ConfirmModal`, `ReasonModal`, `ConfirmProvider`, `useConfirm`, `ToastProvider`, `useToast`, loading/error/empty states |
| Records and activity | `RecordDataTable`, `Pagination`, `ReceiptSlip`, `Figure`, `FigureText`, `Timeline`, `ActivityTable` |
| Authentication | `AuthLayout`, `AuthCard`, `AuthForm`, `PasswordForm`, `PasswordField` |
| Dashboards | Charts, KPI cards, lists, avatars, people panels and Kanban boards |

Prop types and additional exports live in [`src/components`](src/components). Interactive primitives use shadcn/Radix. Styling comes from this package's CSS rather than Tailwind utility classes.

### Tables

Use `RecordDataTable<T>` for data-driven tables. Children-based `DataTable` remains for compatibility.

- Supply `rows`, `rowKey`, an accessible `label`, and `DataTableColumn<T>` definitions with stable keys, headers and render functions.
- Search, sorting, pagination and optional selection are controlled by the app. Fetch or transform the data yourself.
- Supply `pageSize` and `onPageSizeChange`. Reset to page 1 when size changes. Default sizes: 10, 20, 25, 50, 100.
- Select-all affects the current page only. Use `loading`, `error`, `onRetry` and `emptyMessage` for request states.
- `stackOnMobile` turns rows into cards below 640px. Card mode omits selection and sorting controls.

### Details, dialogs and feedback

Use `Tabs variant="underline"` for flat detail navigation, `Divider` between blocks, and `ReviewSections` / `DecisionHistory` with `variant="flat"` inside a card. `Figure` and `FigureText` apply monospace tabular figures to amounts, dates and references. Names and emails keep the body font.

`Modal` supports an `aside` for a two-pane layout. Use `size="2xl"` and `ModalSection` for detailed record views. Mount it only when open. Put `ModalFooter` inside the form when its buttons submit.

Mount `ToastProvider` once in the app shell and call `useToast()`. Mount `ConfirmProvider` beside it and ask with `const askConfirm = useConfirm(); if (await askConfirm({ title, body, confirmLabel, tone }))` instead of the browser's `confirm`, `alert` or `prompt` (the lint fails on those). Name the action on `confirmLabel`; use `tone: "danger"` for a delete or remove, which also starts focus on Cancel. Use `Tooltip` for icon-only controls and `ActivityTable` for tabular events. `Timeline` suits short dated lists.

### Dashboards and Kanban

Charts (`LineChart`, `BarChart`, `DonutChart`) include keyboard/hover tooltips, legends and a table alternative. Shared widgets include KPI cards, grids, lists, avatars and people panels.

Kanban uses dnd-kit through `KanbanBoard`, `KanbanColumn` and `TaskCard`:

- `onMove`, `onColumnsReorder` and `canMove` let the app control ordering and allowed moves. `useBoardArrangement(key)` persists a viewer's arrangement locally.
- `onOpen` opens a card view. Dragging never opens it. Keep interactive controls in the view.
- `fill` enables fixed-height boards with independently scrolling columns. Outside `AppShell`, give the parent a height.
- `pannable` enables mouse/pen dragging on empty board space. Touch keeps native scrolling. Both options default off.
- Keyboard: Space/Enter picks up or drops, arrows move, Escape/Tab cancels. Changes are announced to assistive technology.

## Icons, themes and accessibility

Use **Phosphor icons only** through `<Icon name="..." />`. Add icons to [`icon-map.ts`](src/components/icon-map.ts), which imports from `@phosphor-icons/react/ssr`. Server components draw from the full map. Client components draw from the core set in [`icon-core.ts`](src/components/icon-core.ts) unless a `FullIconMap` is above them (the portal's signed-in layouts have one); any other name still draws, after the full map loads lazily (issue #660). Add a name to the core set only when a signed-out page's client code draws it. Do not hand-draw SVG icons or add another library. Supplied brand artwork is separate. Preserve its [attribution](src/data/channel-icons.ts).

Put `THEME_INIT_SCRIPT` in the `<head>`: it reads the `fxp_theme` cookie (`THEME_COOKIE`) in the browser and resolves Light, Dark or System before paint, so the server markup carries no theme and a page can be prerendered. Wrap a page that shows `ThemeToggle` or `ThemeSelector` in `ThemeProvider` with the preference the server read with `themePreference`, so the controls render in the right state. On a prerendered page, leave `initialPreference` out: the controls render as Dark and take the head script's preference right after hydration, and nothing is saved before that. Use shared semantic tokens from [`theme.css`](src/styles/theme.css). Popup surfaces use `--menu-surface` / `--menu-hover`.

Geist and Geist Mono are self-hosted in [`assets/fonts`](src/assets/fonts) (OFL) and declared in [`base.css`](src/styles/base.css). Do not load fonts from Google Fonts. Render `GeistPreload` once in the app's root layout. The signed-out auth shell uses the same files as the family `Geist Auth` (`font-display: optional`), so a late font never moves the sign-in card; everything else uses `Geist` (`swap`). To change the Geist version, run [`scripts/geist-fonts.py`](scripts/geist-fonts.py) (its header gives the command) and copy the printed fallback metrics into `base.css`.

The signed-out pages load [`auth-bundle.css`](src/styles/auth-bundle.css) instead of the full stylesheet (issue #660). It is generated: it copies every region between `/* auth-bundle:start */` and `/* auth-bundle:end */` in the sheets, in the full sheet's order, inside `@layer fxp-auth`, so the full sheet wins wherever both are loaded. When a signed-out screen (sign-in, password, `/launch`, `/pay`, `/terms`, the 404) needs another rule, put a region around it (top level only), then run `pnpm css:auth-bundle` at the repository root. A test fails while the file is out of date.

Keep visible labels, keyboard navigation, focus rings, reduced-motion support and responsive layouts. Prefer existing primitives over custom interaction wiring. Changes to the inherited CSS cascade require visual comparison in both themes. Form-specific options/data belong in the app. Gallery fixtures belong in `preview/`.

Country data comes from intl-tel-input (MIT). `PhoneInput` remains a compatibility alias for `PhoneField`.

## Checks

```sh
pnpm --filter @fxp/design-system typecheck
pnpm --filter @fxp/design-system test
pnpm run check # repository-wide; required before code pushes
```

Review affected components in the gallery or Storybook at desktop/mobile widths and in both themes.
