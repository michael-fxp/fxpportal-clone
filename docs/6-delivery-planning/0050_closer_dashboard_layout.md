# Plan: Closer Dashboard layout (stats and recent registrations)

Rebuilds `/closers` as a dashboard that follows the layout of the supplied screenshots, using design-system components: a header with **Add New Player**, four stat cards (Registrations, Pending Approval, Approved, Needs Changes) and a **Recent Registrations** card. The full players table moves to a new **My Players** page.

Status: proposed, 28 Oct 2026; decisions made (see **Decisions**). Not built. Follows `0029` (closers dashboard) and `0033` (closer tabs).

```mermaid
flowchart TB
  subgraph Dash["/closers  Closer Dashboard"]
    H["DashboardHeader: title, subtitle, + Add New Player"]
    S["StatGrid: Registrations, Pending Approval, Approved, Needs Changes"]
    R["Panel: Recent Registrations (latest 5) + View all"]
  end
  Tabs["Tab strip: Dashboard | My Players | Onboarding"]
  Tabs --- Dash
  R -->|"View all, stat cards"| MP["/closers/players  My Players<br/>(today's table, tabs, search, paging)"]
  H -->|"Add New Player"| Onb["/closers/onboarding"]
  MP --> Detail["/closers/&lt;id&gt; player page"]
```

## Current state (from the code)

- `/closers` (`closer-dashboard.tsx`) is the full players table: a title, the `CloserTabs` strip (Players | Onboarding), one `RecordDataTable` with tabs All, Pending, Approved, Outstanding and Commissions (soon), search, a closer filter for admins, paging and an Add New Player button in the table toolbar.
- `GET /api/closers/players` returns `rows` (newest first, `ORDER BY submitted_at DESC`), `total` and `counts` for the four tabs (`all`, `pending`, `approved`, `outstanding`); a closer sees only their own submissions, an admin everyone's. There is no count of **changes requested**.
- The design system already has `DashboardHeader`, `StatGrid`, `StatCard` (title, number, optional link, breakdown rows, no caption line), `Panel`, `DataTable`, `EmptyState`.
- The screenshots show an older standalone Closers area (own menu, gold on black). Only its page layout is followed here; the portal's shell, sidebar and theme stay.

## Design

1. **`/closers` becomes the dashboard**, a client component fed by the existing API, with the same gate (admins and closers):
   - `DashboardHeader`: title **Closer Dashboard**, subtitle "Player registrations, approvals and payment tracking.", and an **Add New Player** button in `aside` (to `/closers/onboarding`).
   - `StatGrid` with four `StatCard`s: **Registrations** (Submitted players), **Pending Approval** (Awaiting admin), **Approved** (Approved registrations), **Needs Changes** (Require corrections). The number is the count; the caption is the small line under it. `StatCard` gets one optional **`caption`** prop (design system, with a story and a test) because it has none today.
   - `Panel` **Recent Registrations** with a **View all** link to My Players: the latest **5** submissions in a compact `DataTable` (Player name linking to the player page, Program, Total price, Registration status badge, Submitted). Empty state `EmptyState`: "No registrations yet."
2. **Counts.** The listing gains `changesRequested` (submissions in `changes_requested`, same scope as the other counts). Registrations is the existing `all` count. Recent Registrations reads `GET /api/closers/players?tab=all&page=1&pageSize=5`. No new endpoint and no migration. Admins see every closer's figures, closers their own, as the table does today.
3. **Stat cards link** (`href`) to My Players for the three that have a tab: Registrations to the All tab, Pending Approval to Pending, Approved to Approved (`/closers/players?tab=<tab>`, read once on load). Needs Changes is not a link (the table has no such tab).
4. **My Players page** (`/closers/players`): today's `CloserDashboard` table moved as it is (tabs, search, closer filter, paging, the note about amount paid), minus nothing but its page title (**My Players**, subtitle "All submissions assigned to your account." for closers). `?tab=` picks the starting tab.
5. **Tab strip.** `CloserTabs` becomes **Dashboard | My Players | Onboarding** (routes `/closers`, `/closers/players`, `/closers/onboarding`). This is the one change to the existing strip that the new page needs. Breadcrumbs (`nav.ts`) get `/closers/players`; the sidebar stays (one Closers item).
6. **Unchanged:** access rules, the onboarding form, the player page, approvals, payments, the API's rows and permissions.
7. **Care points:** `/closers/players` sits beside the dynamic `/closers/[id]` route (a static segment wins; ids are UUIDs); every link that points at the table must go to the right page ("Back to Closer Dashboard" after a resubmit goes to the dashboard); four cards fit 1440 px and stack on a phone.

## Todo

- [ ] Design system: `caption` prop on `StatCard` (+ story, markup test).
- [ ] API: `changesRequested` in the listing and `CloserListing` (+ tests in `tests/closers.test.ts`: counts per role, own rows only for a closer).
- [ ] New `/closers/players` page with today's table; `?tab=` support.
- [ ] New dashboard at `/closers` (header, `StatGrid`, `Panel` with `DataTable`, links, empty state, loading and error states) (+ markup tests).
- [ ] `CloserTabs` three tabs, breadcrumbs, and the links in `onboarding-form.tsx`, `closer-player-view.tsx` and `(app)/page.tsx` that point at the table.
- [ ] Update the Playwright specs that open the table (`10`, `20`, `40`, `50`, `60`, `70` and `support/page.ts`: they search the table on `/closers`; use `/closers/players`) and add dashboard checks (four cards, Recent Registrations, Add New Player, empty state wording); read-only.
- [ ] Look at it in a browser, light and dark, 1440 px and a phone width, as a closer and as an admin.
- [ ] Docs: portal README, `0029` and `0033` notes, `PLAN_STATUS.md` row. `pnpm run check`; deploy through the normal push.

**Done when:** `/closers` shows the header, the four stat cards with the right counts and the latest five registrations, the full table lives on My Players with its tabs and filters, every old link still lands on the right page, and the tests, typecheck and lint pass.

## Decisions (made 28 Oct 2026)

| Question | Decision | Why |
|---|---|---|
| How much of the screenshots to follow | The dashboard page only; the portal shell and sidebar stay | The screenshots come from an older standalone app; the page layout is what is wanted |
| Where the players table goes | New My Players page (`/closers/players`) | The dashboard stays short; nothing is lost from the table |
| Recent Registrations | Latest 5: name, program, price, status, date, with View all | Compact, matches the screenshot's card |

Consequence noted: the tab strip changes from two tabs to three (Dashboard, My Players, Onboarding), which is needed to reach the two pages.

## To confirm

- Nothing open.
