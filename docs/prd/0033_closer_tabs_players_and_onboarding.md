# Plan: Closer page with two tabs, Players and Onboarding

Follows `0031` (Closer Dashboard) and `0026` (Closer role). Onboarding stops being its own sidebar item and becomes the second tab of **Closers**, next to the player table. Same access as today: admins and closers only.

Status: built (27 Oct 2026). See **As built** at the end.

## Current state

- The sidebar lists **Closers** and **Onboarding** separately (`src/lib/nav.ts`), both for admins and closers.
- `/closers` is the player table. Its **Add New Player** icon button, the **Edit** link on a returned row and **Edit and resubmit** on the player view all go to `/onboarding` (`?from=<id>` for a correction).
- `/onboarding` is a page of its own (`src/app/(app)/onboarding/page.tsx`), with its own breadcrumb and a confirmation that links back to `/closers`.

## Steps

1. **Routes (0.25 day).** `/closers` stays the **Players** tab. The form moves to `/closers/onboarding`, the **Onboarding** tab, with the same `?from=<id>` correction. `/onboarding` redirects to `/closers/onboarding` and keeps `from`, so saved links and the admin's old bookmarks still work. The static `onboarding` segment wins over `/closers/[id]`, so no player id can collide with it.
2. **Page tabs (0.5 day).** A small `CloserTabs` strip (design-system `Tabs`, `Players` and `Onboarding`) at the top of both pages, driven by the route so the browser back button and a refresh keep the tab. It is not shown on a single player's page, which keeps its breadcrumb back to Closers.
3. **Sidebar and navigation (0.25 day).** Remove the **Onboarding** item from `nav.ts`. The closer's menu becomes Closers and Settings; the admin keeps Closers in its place. Breadcrumbs: `Closers > Onboarding` for the second tab.
4. **Links (0.25 day).** **Add New Player** (icon button), **Edit** and **Edit and resubmit** point to `/closers/onboarding`. After a submission the confirmation's link goes back to the Players tab. The page copy that says "Onboarding Player" keeps its heading; only the route changes. The `canOnboard` check stays on the new page and in `POST /api/onboarding`, unchanged.
5. **Tests and checks (0.5 day).** Update the nav, search and breadcrumb tests in `tests/dashboard.test.ts` (closer: Closers, Settings; admin: no Onboarding item). Add a test that `/onboarding` redirects with `from` kept, and that staff still get `/forbidden` on the new route. Check in the browser at desktop and 390 px, as admin and as the test closer: tab switching, back button, a correction opened from a returned row, and the Players tab's own status tabs. Update `PLAN_STATUS.md`, the README (Closer Dashboard section) and `0031`'s As built note.

**Done when:** the sidebar has no Onboarding item; **Closers** shows a Players tab and an Onboarding tab; the add button and the edit links open the Onboarding tab; old `/onboarding` links still arrive at the form; and access is unchanged (staff refused).

## Decisions to confirm (built as proposed unless you say otherwise)

- **Status tabs.** Players keeps its existing tabs (All Players, Pending Approvals, Approved Players, Outstanding Payments, Commissions) inside the table toolbar. That puts two tab rows on one page; the alternative is turning those into a filter dropdown. Proposed: keep them as they are.
- **Route.** Separate route per tab (proposed, shareable and back-button friendly) or one `/closers` page that swaps content in place with `?tab=onboarding`.
- **Unsaved form.** Switching to Players mid-form leaves the page; the form's saved draft already restores it when the closer returns, so nothing extra is built.

## As built

- **Routes:** `src/app/(app)/closers/onboarding/page.tsx` holds the form (same `?from=` correction, same `canOnboard` check). `src/app/(app)/onboarding/page.tsx` is now a redirect that keeps a valid `from`.
- **Tabs:** `src/components/closer-tabs.tsx` (design-system `Tabs`, route-driven) at the top of the Players and Onboarding pages; the status tabs stay in the table toolbar as proposed.
- **Navigation:** Onboarding item removed from the sidebar for everyone; breadcrumb `Closers > Onboarding`. The header page search no longer finds Onboarding because it searches sidebar items.
- **Links:** Add New Player, Edit and Edit and resubmit point to `/closers/onboarding`.
- **Tests:** nav, search and breadcrumb tests updated and a redirect test added. 160 portal tests pass; typecheck and lint are clean.
- **Players page (27 Oct 2026; now Approved Players at `/approved-players`, plan 0038):** the Player Management | Onboarding Player strip on `/players` is removed with `players-sections.tsx`; Onboarding lives only in Closers, and `/players?section=onboarding` redirects to `/closers/onboarding`. The table's own tabs (Active, Completed, Paused, Onboarding players) are unchanged.
- **Not checked:** the tabs in a browser (no screenshots, no dark mode or 390 px), and the redirect on production.
- **Update (plan 0050):** the strip is now **Dashboard | My Players** (`/closers`, `/closers/players`) and is shown on those two pages only; the **Onboarding tab is removed**. The form stays at `/closers/onboarding`, reached by the **Onboard player** button (renamed from Add New Player) in the dashboard header and the My Players toolbar, with a Back to Closer Dashboard link and the breadcrumb `Closers > Onboarding`. `/onboarding` and `?from=` work as before.
