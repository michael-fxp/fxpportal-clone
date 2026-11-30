# Dashboard home page and sidebar

Status: implemented and checked locally as admin and staff (desktop, collapsed, mobile drawer, keyboard). The sidebar uses its own off-canvas drawer below 900 px instead of the `Drawer` component. Dashboard figures are sample data; the nav-to-hub mapping for the placeholder items is provisional.

Replace the portal's top menu bar with a sidebar, and add a dashboard home page laid out like the "Admin dashboard" mock. Everything on the dashboard uses **sample data** for now. Build the layout parts in `apps/shared/design-system`; the portal only composes them.

## Decisions

- **Sidebar style** follows the "Gridlines" reference: a rounded light card with the logo and product name at the top, a user switcher (avatar, name, role), a search box with a shortcut hint, nav items with icons and an active state, a count badge, an optional collapsible group, a small section with a "+" action, and "Collapse menu" at the bottom. The colours come from the design-system light theme (gold accent). The dashboard mock shows a dark rail; the sidebar reference you gave takes priority, and a dark `tone` can be added later.
- **Logo:** the existing FUTXPERFORM `Logo` sits in the sidebar header (a small mark when collapsed).
- **Navigation:** Dashboard, Players, Assets, Requests, Partners, Messages, Settings, as in the mock. Only Dashboard and Users (admins) go anywhere today; the other items show as disabled with a "Soon" hint until those hubs exist. Items are filtered by the user's hub access and role.
- **Routes:** `/` becomes the dashboard. The workspace chooser moves to `/workspaces` and gets a sidebar link. `/users` and `/users/[id]` move into the same shell, so the old top bar goes away.
- **Sample data** lives in one file, `src/lib/dashboard-sample.ts`, labelled as sample and typed so a later API response can replace it without touching the components.

## Implementation

1. **Design-system layout parts.** Add `AppShell` (sidebar plus content area plus slim top bar), `Sidebar`, `SidebarItem` (icon, label, badge, `active`, `disabled`), `SidebarSection` (title, optional action), `SidebarUser` (avatar, name, role, menu slot) and `SidebarSearch`. Keyboard: Tab order follows the visual order, the active item has `aria-current="page"`, and "/" or Cmd+F focuses search. A collapse toggle shrinks it to an icon rail with tooltips; the state is saved in a cookie so the server can render it without a flash. Below 900 px the sidebar becomes a drawer opened from a menu button, using the existing `Drawer`.
2. **Design-system dashboard parts.** Add `StatCard` (title, big number, icon, up to four coloured breakdown rows), `Panel` (titled card with an optional right-hand control), `BarList` (labelled horizontal bars with values, for the pathway), `Metric` (number, caption and a +/- change), and priority and status chips that reuse `Badge`. The "Needs attention" list reuses `DataTable`, with an `ActionMenu` or a button for the action column.
3. **Sample data and helpers.** `dashboard-sample.ts` holds the greeting inputs, six cards (Players 248, Assets 17, Requests 12, Partners 9, Messages 7, Opportunities 36, each with breakdown rows), the pathway counts (Asset Creation 52, Profile Live 76, Presenting 63, In Discussions 38, Offer Awaiting 8, Signed 20), the 30-day activity figures (128 opportunities posted, +12%; 64 player requests, +9%), and about five needs-attention rows (priority, item, type, status, action). Pure helpers: `greeting(hour)`, `formatLongDate(date, zone)` in the business time zone, and `isActive(pathname, href)` for the nav.
4. **Portal shell and pages.** Add an `(app)` route group whose layout checks the session, builds the nav from role and hubs, and renders `AppShell`. Move `/users` pages into it, and add `/` (dashboard: greeting with the user's first name and the date, six stat cards, pathway panel, activity panel, needs-attention list) and `/workspaces`. Delete the old `(admin)` layout and the chooser's own header. Sign out moves into the user menu. Keep the admin-only check on `/users`.
5. **Preview gallery.** Add Sidebar (expanded, collapsed, with badge and disabled items) and the dashboard widgets to `apps/shared/design-system/preview`, so they are reviewed there first.
6. **Verify.** Typecheck, lint, tests and build. Unit tests for `greeting`, `formatLongDate` and `isActive`. In a signed-in browser as admin and as staff: nav items and active state, collapse and its saved state, mobile drawer, keyboard use, and the dashboard at desktop, tablet and phone widths against the mock. Update the portal and design-system READMEs.

## Out of scope

- Real data, charts that fetch, the Players, Assets, Requests, Partners, Messages and Settings pages, and the notification bell's contents (the bell is shown, with no list yet).
- Per-role dashboards beyond showing or hiding nav items; role-specific content comes with each hub.
- A dark sidebar variant.

## Risks

- The mock's nav (Players, Assets, ...) does not match the hub names (Closers, Creatives, ...). The plan shows the mock's items as disabled placeholders; confirm the final mapping before wiring them to real pages.
- Moving `/` to a dashboard changes where sign-in lands. Sign-in should keep going to `/`, which now shows the dashboard, so no redirect change is needed.
