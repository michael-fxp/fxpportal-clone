# Plan: Closer Dashboard layout (stats and recent registrations)

Rebuilds `/closers` as a dashboard that follows the layout of the supplied screenshots, using design-system components: a header with **Onboard player**, four stat cards (Registrations, Pending Approval, Approved, Needs Changes) and a **Recent Registrations** card. The full players table moves to a new **My Players** page.

Status: built and deployed, 28 Oct 2026 (commit 96fc97c, then d09d5f1 which added the My Players route page that the first push was missing; GitHub run 40642675758: deploy-portal succeeded in 78 s, engine job skipped; checked on production as admin and closer); decisions made (see **Decisions**), deviations in **As built**. Follows `0029` (closers dashboard) and `0033` (closer tabs).

```mermaid
flowchart TB
  subgraph Dash["/closers  Closer Dashboard"]
    H["DashboardHeader: title, subtitle, + Onboard player"]
    S["StatGrid: Registrations, Pending Approval, Approved, Needs Changes"]
    R["Panel: Recent Registrations (latest 5) + View all"]
  end
  Tabs["Tab strip: Dashboard | My Players"]
  Tabs --- Dash
  R -->|"View all, stat cards"| MP["/closers/players  My Players<br/>(today's table, tabs, search, paging)"]
  H -->|"Onboard player"| Onb["/closers/onboarding<br/>(no tab)"]
  MP --> Detail["/closers/&lt;id&gt; player page"]
```

## Current state (from the code)

- `/closers` (`closer-dashboard.tsx`) is the full players table: a title, the `CloserTabs` strip (Players | Onboarding), one `RecordDataTable` with tabs All, Pending, Approved, Outstanding and Commissions (soon), search, a closer filter for admins, paging and an Add New Player button in the table toolbar.
- `GET /api/closers/players` returns `rows` (newest first, `ORDER BY submitted_at DESC`), `total` and `counts` for the four tabs (`all`, `pending`, `approved`, `outstanding`); a closer sees only their own submissions, an admin everyone's. There is no count of **changes requested**.
- The design system already has `DashboardHeader`, `StatGrid`, `StatCard` (title, number, optional link, breakdown rows, no caption line), `Panel`, `DataTable`, `EmptyState`.
- The screenshots show an older standalone Closers area (own menu, gold on black). Only its page layout is followed here; the portal's shell, sidebar and theme stay.

## Design

1. **`/closers` becomes the dashboard**, a client component fed by the existing API, with the same gate (admins and closers):
   - `DashboardHeader`: title **Closer Dashboard**, subtitle "Player registrations, approvals and payment tracking.", and an **Onboard player** button in `aside` (to `/closers/onboarding`).
   - `StatGrid` with four `StatCard`s: **Registrations** (Submitted players), **Pending Approval** (Awaiting admin), **Approved** (Approved registrations), **Needs Changes** (Require corrections). The number is the count; the caption is the small line under it. `StatCard` gets one optional **`caption`** prop (design system, with a story and a test) because it has none today.
   - `Panel` **Recent Registrations** with a **View all** link to My Players: the latest **5** submissions in a compact `DataTable` (Player name linking to the player page, Program, Total price, Registration status badge, Submitted). Empty state `EmptyState`: "No registrations yet."
2. **Counts.** The listing gains `changesRequested` (submissions in `changes_requested`, same scope as the other counts). Registrations is the existing `all` count. Recent Registrations reads `GET /api/closers/players?tab=all&page=1&pageSize=5`. No new endpoint and no migration. Admins see every closer's figures, closers their own, as the table does today.
3. **Stat cards link** (`href`) to My Players for the three that have a tab: Registrations to the All tab, Pending Approval to Pending, Approved to Approved (`/closers/players?tab=<tab>`, read once on load). Needs Changes is not a link (the table has no such tab).
4. **My Players page** (`/closers/players`): today's `CloserDashboard` table moved as it is (tabs, search, closer filter, paging, the note about amount paid), minus nothing but its page title (**My Players**, subtitle "All submissions assigned to your account." for closers). `?tab=` picks the starting tab.
5. **Tab strip and the Onboard player button.** The **Onboarding tab is removed**: `CloserTabs` becomes **Dashboard | My Players** (routes `/closers`, `/closers/players`) and is shown on those two pages only. The onboarding form stays at `/closers/onboarding` with no tab, reached by the **Onboard player** button (renamed from **Add New Player**) in the dashboard header and in the My Players table toolbar (`addLabel` in `closer-dashboard.tsx`); the form page keeps its breadcrumb (Closers > Onboarding, the first part links to the dashboard) and the existing Cancel behaviour of the form. Breadcrumbs (`nav.ts`) get `/closers/players`; the sidebar stays (one Closers item).
6. **Unchanged:** access rules, the onboarding form, the player page, approvals, payments, the API's rows and permissions.
7. **Care points:** `/closers/players` sits beside the dynamic `/closers/[id]` route (a static segment wins; ids are UUIDs); every link that points at the table must go to the right page ("Back to Closer Dashboard" after a resubmit goes to the dashboard); four cards fit 1440 px and stack on a phone.

## Todo

- [x] Design system: `caption` prop on `StatCard` (+ story, markup test).
- [x] API: `changesRequested` in the listing and `CloserListing` (+ tests in `tests/closers.test.ts`: counts per role, own rows only for a closer).
- [x] New `/closers/players` page with today's table; `?tab=` support.
- [x] New dashboard at `/closers` (header, `StatGrid`, `Panel` with `DataTable`, links, empty state, loading and error states) (+ markup tests).
- [x] `CloserTabs` two tabs (Dashboard, My Players; no Onboarding tab, none on the form page), the **Onboard player** label in the header and the My Players toolbar, breadcrumbs, and the links in `onboarding-form.tsx`, `closer-player-view.tsx` and `(app)/page.tsx` that point at the table.
- [x] Update the Playwright specs that open the table (`10`, `20`, `40`, `50`, `60`, `70` and `support/page.ts`: they search the table on `/closers`; use `/closers/players`) and rename the button in `support/page.ts` (`openOnboarding`) and the `20-dashboard` test that expects the Onboarding tab, and add dashboard checks (four cards, Recent Registrations, Onboard player, empty state wording); read-only (typechecked and linted, not run).
- [x] Look at it in a browser, light and dark, 1440 px and a phone width, as a closer and as an admin (a Vite harness with the real components and a stubbed `fetch`, not the deployed app).
- [x] Docs: portal README, `0029` and `0033` notes, `PLAN_STATUS.md` row. `pnpm run check` passes; deploy through the normal push (not done yet).

**Done when:** `/closers` shows the header, the four stat cards with the right counts and the latest five registrations, the full table lives on My Players with its tabs and filters, every old link still lands on the right page, and the tests, typecheck and lint pass.

## Decisions (made 28 Oct 2026)

| Question | Decision | Why |
|---|---|---|
| How much of the screenshots to follow | The dashboard page only; the portal shell and sidebar stay | The screenshots come from an older standalone app; the page layout is what is wanted |
| Where the players table goes | New My Players page (`/closers/players`) | The dashboard stays short; nothing is lost from the table |
| Recent Registrations | Latest 5: name, program, price, status, date, with View all | Compact, matches the screenshot's card |
| Add New Player and the Onboarding tab | The button is renamed **Onboard player**; the Onboarding tab is removed (the strip is Dashboard and My Players) | Requested 28 Oct: the form is reached from the button, not from a tab |

Consequence noted: the tab strip changes from Players and Onboarding to Dashboard and My Players, which is needed to reach the two pages; `/closers/onboarding` remains a page without a tab.

## To confirm

- Nothing open.

## As built (28 Oct 2026)

Built as designed, with these differences and additions:

- **Files.** The table moved unchanged to `src/components/closer-players.tsx` (`CloserPlayers`, props `initialTab` and `admin`) behind `src/app/(app)/closers/players/page.tsx`, which validates `?tab=` with `startingTab()` in `src/lib/closers.ts`. `src/components/closer-dashboard.tsx` is now the new dashboard, in three small exported parts (`CloserDashboardHeader`, `RegistrationStats`, `RecentRegistrations`) so they can be tested as markup. `dashboardCards()`, `REGISTRATION_TONE`, `submittedDate()` and `RECENT_REGISTRATIONS` live in `src/lib/closers.ts`.
- **`changesRequested` is `counts.changesRequested`** in the listing (the type is `Record<CloserTab, number> & { changesRequested: number }`). It follows the same scope as the other counts, including the closer filter, and leaves out a submission that was already corrected. **Pending Approval is `counts.pending`, which includes the changes-requested submissions** (the Pending Approvals tab it links to lists them), so Needs Changes is a subset of it. The card caption "Awaiting admin" is therefore slightly generous; the number matches the table it links to.
- **Design system: one addition the plan did not list.** `StatGrid` takes `columns={4}` (class `dash-stats--4`, two across below 1100 px, one below 560 px), because the grid was three across and four cards would have wrapped 3 + 1 at 1440 px. The caption has a dark-theme colour rule. Story "StatCard with caption, four across" and `tests/stat-card.test.tsx`.
- **Onboard player on the dashboard is a link styled as a button** (`<a class="btn">`, to `/closers/onboarding`), as the other link buttons in the portal; the My Players toolbar one stays the table's button. The Playwright helper `openOnboarding` clicks the link.
- **Onboarding page.** The form had no Cancel, so the way back is the breadcrumb (Closers links to the dashboard) plus a new "Back to Closer Dashboard" link. Without the tab strip its heading is now **Onboard player** (it was "Closer Dashboard" with the role line); the correction copy is unchanged.
- **My Players** uses `DashboardHeader` like the dashboard (title, subtitle; the closer text is the plan's, the admin text is "Every closer's submissions, approvals and balances."), so the heading sits at the same place when the tabs are switched. The page passes `admin` from the session so an admin's first paint already has the Closer column.
- **Back links** on the player page now read "Back to My Players" and go to `/closers/players` (the list a player is opened from); only the confirmation after a resubmit goes to the dashboard.
- **Loading and error.** Until the listing arrives the cards show a dash and the panel "Loading registrations…"; on failure the panel shows the message with **Try again** (the cards keep any earlier figures). The listing is read again when the window regains focus, like the table.
- **CSS.** `globals.css`: inside a page grid the header and panel drop their own margins (`.admin-grid>.dash-header`, `.admin-grid>.dash-panel`), and link buttons in the header aside and a panel header have no underline.
- **Tests.** `tests/closer-dashboard-ui.test.ts` (header, four cards, Recent Registrations in its four states, the tab strip; the router is faked with `AppRouterContext`), two tests and an updated expectation in `tests/closers.test.ts` (counts per role and scope, `startingTab`), breadcrumbs in `tests/dashboard.test.ts`, `design-system/tests/stat-card.test.tsx`. `pnpm run check` passes (portal 273, engine 62, design system 77).
- **Playwright (typechecked and linted, not run).** `20-dashboard.spec.ts` rewritten (dashboard: header, tabs without Onboarding, four cards against the API's counts, a card opening its tab, Recent Registrations at most five and its empty state only when the API has no rows, Onboard player and the way back; My Players: tabs, counts, `?tab=` including bad values, Closer column, the toolbar button); `10`, `40`, `50`, `60`, `70` and `support/page.ts` point at `/closers/players` or the new button; `90` and `35` needed nothing. `80`'s "Onboarding" tab is the Approved Players tab and is unchanged.
- **Looked at in a browser** with a Vite harness (the real `PortalShell`, `CloserDashboard`, `CloserPlayers` and design system, `next/link` and `next/navigation` stubbed, `fetch` stubbed), as a closer and as an admin, light and dark, 1440 px and 390 px, with data, empty, loading and error. Four cards sit in one row at 1440 px and stack at 390 px; no horizontal page overflow. At 390 px the Recent Registrations table scrolls sideways inside its card (price, status and date are off screen), like the other tables. The dash shown for a figure that has not loaded is a heavy bar at 44 px. The harness and its files were removed.
- **Not verified:** the real routes in `next dev` or production (that `/closers/players` wins over `/closers/[id]`, and `?tab=` on a live request), the Playwright specs, and the dashboard against real data.

## Follow-up: Closers sidebar group (28 Oct 2026, deployed: commit 6d6d74a, GitHub run 40644002491)

On request, the sidebar gets a **Closers** group (below the home Dashboard) with **Dashboard** (`/closers`), **Onboard Player** (`/closers/onboarding`) and **My Players** (`/closers/players`), replacing the single Closers item; admins and closers see it, staff do not. The Dashboard | My Players tab strip on those pages stays.

- The sidebar marks one item as current, the most specific match (`activeHref` in the design system), so `/closers/players` lights up My Players only; a player page (`/closers/<id>`) lights up the group's Dashboard.
- The go-to-page search now finds these items; typing `players` reaches My Players first (menu order), and `closers` alone no longer matches an item (the group title is not searched).
- Tests: `tests/dashboard.test.ts` (menu order and search), `e2e/10-access.spec.ts` and `50-admin.spec.ts` (the menu lists), design-system `tests/active-href.test.tsx`.
- Checked on production, read only, as admin and closer: the group shows under the home Dashboard, the current item is Dashboard on `/closers`, My Players on `/closers/players` and Onboard Player on `/closers/onboarding`, and a closer's menu is the three items plus Settings.
- **Tab strip removed (28 Oct 2026).** On request the Dashboard | My Players tab strip is gone from both pages (the `CloserTabs` component and its test are deleted); the sidebar group is the only navigation between them. Specs `20-dashboard` now expect no `Closers sections` tablist.
- **Onboard player button removed from the dashboard header (28 Oct 2026).** On request; the form is reached from the sidebar (Onboard Player) and from the button in the My Players table toolbar. `e2e/support/page.ts` (`openOnboarding`) now clicks the sidebar link.
- Both removals deployed 28 Oct 2026 (commit 50bde1e, GitHub run 40645292691) and checked on production, read only, as admin and closer: no `Closers sections` tablist and no Onboard player link on the dashboard or My Players; the My Players toolbar keeps its Onboard player button.
- **Collapsible Closers group, admin only (28 Oct 2026, deployed: commit 237bab2, GitHub run 40647392102).** For admins the Closers group heading is a toggle (chevron, `aria-expanded`) that hides or shows Dashboard, Onboard Player and My Players, which are indented 16px under it; it starts open and opens again when the current page is inside it. A closer's menu is unchanged (open, flat, no toggle). Design system: `collapsible` on `SidebarGroupData`, the exported `SidebarGroup`, styles in `app.css` and `theme.css`; portal: `collapsible` in `nav.ts` for admins only; tests in `tests/sidebar-group.test.tsx`, `tests/dashboard.test.ts` and `e2e/50-admin.spec.ts`. The open or closed state is not remembered between visits.
- Checked on production, read only: the admin's toggle starts open, hides and shows My Players on click, and a closer has no toggle; on the Onboard player page the heading-to-description gap is 12px (the spacing fix went out in the same commit).
- **Player Approvals joins the group (plan 0051, 28 Oct 2026).** For admins the Closers group now holds four items: Dashboard, Onboard Player, My Players and Player Approvals (`adminOnly`, so a closer's group is still the three items). While the group is collapsed its toggle shows the total of its items' numeric badges (the pending approvals count); open, the count sits on the item. Design system: `closedBadgeTotal` and `SidebarGroupToggle` in `app-shell.tsx`; test in `tests/sidebar-group.test.tsx`.
