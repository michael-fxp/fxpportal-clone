# Plan: Move Players under Player Approvals and rename it "Approved Players"

The owner wants the Players menu item to sit directly under Player Approvals and to be called "Approved Players", in the sidebar and on the page. It is a naming and ordering change only: the route, the data and the access rules stay as they are. Approving a player in Player Approvals is what puts them on this list (the approval writes the GHL contact and adds the `pro_pathway` tag, README plans 0022 and 0027), so the order and the name read as one flow: approve, then find them under Approved Players.

Status: built and deployed (27 Oct 2026). See **As built** at the end. Decisions made the same day (see **Decisions**): the page moves to `/approved-players` with a redirect from `/players`.

## Current state

- **Sidebar order (admin), first group** (`GROUPS` in `apps/portal/src/lib/nav.ts`): Dashboard, **Players**, Closers, **Player Approvals**, Assets (Soon), Requests (Soon), Partners (Soon), Messages (Soon). Then Administration (Users), then Workspaces and Settings. Players sits second, with Closers between it and Player Approvals.
- **Players item:** label `Players`, icon `players` (Phosphor `Users`), href `/players`, `adminOnly: true`. Staff and closers never see it; the page redirects non-admins to `/forbidden` and `/api/players` returns 403 to them.
- **Player Approvals item:** `check-circle`, `/player-approvals`, admin-only, carries the pending count badge (`count: "pendingApprovals"`, supplied by `(app)/layout.tsx`). The badge belongs to the item, so moving items does not touch it.
- **Page:** `(app)/players/page.tsx` shows the subtitle "Manage player profiles, statuses, and partner visibility." and the h1 "Player Management". `PlayersPage` has four tabs: Active Players, Completed Players, Paused Players, Onboarding.
- **Breadcrumb:** `breadcrumbsFor("/players")` gives Dashboard / Players. **Search:** the header search uses the sidebar labels (`searchPages`, `findDestination`), so the label change flows into it.
- **Where Players is a name elsewhere:** the Dashboard "Players" stat card (links to `/players`), the Closers page tab strip (Players | Onboarding), the Closers status tab "Approved Players" (`CLOSER_TABS` in `src/lib/closers.ts`), and several "Player Management" / "Player Portal Management" phrases in messages, comments, README and plans. The Workspaces tiles (`src/lib/hubs.ts`) do not mention Players, so nothing changes there.

## Design

**New order (admin):** Dashboard, Closers, Player Approvals, **Approved Players**, Assets, Requests, Partners, Messages; the other groups stay as they are. Only Players moves; Closers rises to second place because Players leaves. Staff and closer menus do not change (they never had the item).

- **Sidebar label:** `Approved Players`, same icon, href and `adminOnly`.
- **Page:** h1 `Approved Players`. The subtitle stays. "Player Management" is dropped from the page; the tabs keep their names (Active, Completed, Paused Players, Onboarding).
- **Breadcrumb:** Dashboard / Approved Players, for `/approved-players`.
- **Header search:** typing `approved` or `players` finds the page. One side effect: `player` used to match Players first and now matches Player Approvals first (labels are searched in menu order). `players` still reaches Approved Players, because Player Approvals does not contain it.
- **Route:** the page moves to **`/approved-players`** (decided). The old `/players` address stays as a permanent redirect (308) so bookmarks and the `?section=onboarding` link keep working: `/players` goes to `/approved-players`, and `/players?section=onboarding` still goes to `/closers/onboarding` (plan 0033). What moves: `src/app/(app)/players/page.tsx` to `src/app/(app)/approved-players/page.tsx`, the sidebar `href`, the breadcrumb path, the dashboard Players card link (`src/app/(app)/page.tsx`), the active-link match, `tests/dashboard.test.ts` and `e2e/10-access.spec.ts`. **The API moves too, to `/api/approved-players`** (decided): the folder `src/app/api/players/` (`route.ts`, `facets/route.ts`, `[id]/workflow/route.ts`) becomes `src/app/api/approved-players/`, giving `GET /api/approved-players`, `GET /api/approved-players/facets` and `POST /api/approved-players/[id]/workflow`. Callers: `players-page.tsx` (list, retry and workflow), `player-filters-modal.tsx` (facets) and `tests/closer-access.test.ts` (imports and request paths). There is **no redirect for the API**: only the portal's own pages call it, and a page left open from before the deploy shows its normal list error until it is refreshed (the page retries once, then shows the retry button). The route behaviour, access checks and rate-limit scope are unchanged. The separate Closers API `/api/closers/players` is a different thing and stays.
- **Icon:** keep `players` (`Users`, a group of people, already in the design-system icon map). Nothing to add to `icons.tsx`. `user-check` is also in the map and would fit the name, but the Approve dialog already uses it for another meaning.
- **Dashboard card:** leave "Players" (it counts Active, Paused, Completed and Onboarding together). It links to the renamed page.
- **Messages and docs:** change user-facing "Player Management" and "Player Portal Management" to "Approved Players" (onboarding-form.tsx line 204, `player-approval-detail.tsx` approve message and notes).

**Name collision.** The Closers page already has a status tab named "Approved Players": the closer's own submissions the approver accepted. An admin sees both names (a sidebar page and a tab on Closers); closers never see the sidebar item. They are not the same list: the tab reads portal submissions, the page reads GHL. Keep them apart by context (a tab under the Closers heading and breadcrumb versus a top-level page), and leave the Closers tab alone: its siblings are "All Players", "Pending Approvals" and "Outstanding Payments", and it appears in `closers.ts`, README, plans 0031 and 0033 and `20-dashboard.spec.ts`. Playwright is not affected: that spec finds the tab by role "tab", the sidebar item is a link.

**Caveat: who is on the list.** The list is GHL contacts of type Customer (`REQUIRED_CONTACT_TYPE`), not portal approvals. Active and Onboarding also need the `pro_pathway` tag, which approval adds but anyone or any GHL workflow can add. Completed (tag `program_completed`) and Paused (Program Status "Pause") do not need `pro_pathway` at all. So a Customer contact that was never approved in the portal (an older player, or one tagged in GHL) can show up, and an approved player whose contact is not yet type Customer does not (README known issue 2). The name fits the normal flow but is not a guarantee. Nothing in the code cross-checks the portal's approvals.

## Todo

- [x] `src/lib/nav.ts`: move the Players entry to directly after Player Approvals, label `Approved Players`, `href: "/approved-players"`; breadcrumb label; update the comment on line 12.
- [x] Move the page to `src/app/(app)/approved-players/page.tsx` (h1 `Approved Players`, fix the doc comment, keep the admin-only check) and leave `src/app/(app)/players/page.tsx` as the permanent redirect described above (query-aware: `?section=onboarding` still goes to `/closers/onboarding`). Update the dashboard Players card link in `src/app/(app)/page.tsx` and the active-link check.
- [x] `tests/dashboard.test.ts`: add an exact-order assertion for the admin menu; admin and staff label checks use `Approved Players`; the `PLAY` search test expects `["/player-approvals", "/approved-players"]`; add a breadcrumb assertion for `/approved-players`; `findDestination(groups, "players")` now returns `/approved-players`; add `approved`.
- [x] `src/components/onboarding-form.tsx` (line 204) and `src/components/player-approval-detail.tsx` (lines 31, 102, 107, 145): wording; update any test that asserts those strings.
- [x] Move `src/app/api/players/` to `src/app/api/approved-players/`; update the fetch paths in `src/components/players-page.tsx` (three places) and `src/components/player-filters-modal.tsx`, and the imports and request paths in `tests/closer-access.test.ts` (lines 7-9, 59-61, 145); check with a search that nothing still says `/api/players`.
- [x] Comments and test messages that say Player (Portal) Management: `api/approved-players/route.ts`, `lib/player-approvals.ts`, `server/onboarding-ghl.ts`, `tests/onboarding-api.test.ts`.
- [x] `apps/portal/e2e`: no spec reads the sidebar item or "Player Management" today; add one check in `20-dashboard.spec.ts` or `50-admin.spec.ts` that the admin sidebar shows Approved Players below Player Approvals and opens `/approved-players`; change the closer's refused-pages list in `10-access.spec.ts` to `/approved-players` (and keep `/players`, which must still end at `/forbidden` for a closer); add a signed-in admin check that `/players` redirects to `/approved-players` (written only, not run against production here).
- [x] `apps/portal/README.md` (lines 25, 48, 58, 65, 94, 126) and plans 0033 and 0036: change the API paths in README line 31 and in plans 0009 and 0016 (`/api/players...` to `/api/approved-players...`, noting the old path in 0009 and 0016 as historical); name the page "Approved Players (`/approved-players`, old address `/players` redirects)"; leave the Closers tab wording.
- [x] `PLAN_STATUS.md`: update the 0038 row when built. Run `pnpm test` in `apps/portal`, then Playwright in `tests/` before the commit (repo habit).

## Done when

The admin sidebar reads Dashboard, Closers, Player Approvals, Approved Players, Assets, Requests, Partners, Messages; the item opens `/approved-players`, whose h1 and breadcrumb say Approved Players, and `/players` redirects there; staff and closer menus are unchanged; the header search finds the page by `approved` and `players`; no user-facing text still says Player Management; tests pass.

## Decisions

| Question | Decision | Why |
|---|---|---|
| Route | Rename to `/approved-players` with a permanent redirect from `/players` | The address matches the name; the redirect keeps bookmarks and the onboarding link working |
| API path | Rename to `/api/approved-players`, no redirect | Page and API names match; only the portal's own pages call the API, so nothing external breaks |
| Page heading | `Approved Players` only; "Player Management" dropped | Menu, heading and breadcrumb agree |
| Closers "Approved Players" tab | Left as it is | Different list under a different page; accept that the sidebar page lists GHL Customers, not only portal-approved players |
| Icon | Keep the existing `players` icon | Group of people, already in the icon map, distinct from Player Approvals' `check-circle` |

## To confirm

- Nothing open. One effect to know: a browser tab left open on the old page during the deploy shows the list error until it is refreshed.

## As built

- **Menu:** the admin sidebar is Dashboard, Closers, Player Approvals, Approved Players, Assets, Requests, Partners, Messages; staff and closer menus are unchanged. Breadcrumb Dashboard / Approved Players; the header search finds the page by `approved` and `players`, and `player` now matches Player Approvals first.
- **Page and routes:** the page and its API moved to `/approved-players` and `/api/approved-players` (`list`, `facets`, `[id]/workflow`). `/players` is a permanent redirect (308; `?section=onboarding` still goes to `/closers/onboarding`); a closer opening `/players` ends at `/forbidden`. The dashboard Players card links to the new page.
- **Wording:** page heading `Approved Players`; the onboarding form and Closers tab say "not added to Approved Players until approved". In the Approve dialog and its messages I used "GHL contact" instead of "Player Portal Management contact", because that text names the GHL contact, not the page (a deviation from the plan, which listed those lines for rewording).
- **Tests and checks:** `dashboard.test.ts` (exact menu order, labels, search, breadcrumb) and `closer-access.test.ts` (new API paths) updated; 184 portal tests, typecheck and lint pass and `next build` lists the new routes. Playwright specs were updated (`10-access`, `50-admin`: menu order, opening the page, the redirect) and run against production after the deploy as the admin and the closer: all 9 selected checks pass (sidebar order and page, `/players` redirect, the closer refused at the admin pages including `/approved-players` and `/players`).
- **Left as is:** the Closers status tab "Approved Players" (different list), the `players` icon, and the dashboard stat card title "Players".

## Note (28 Oct 2026, plan 0051)

Player Approvals moved into the admin's collapsible **Closers** group, after My Players. Approved Players stays top-level and is now the first item of the main group, still the next link after Player Approvals in the flat order, so the "directly under Player Approvals" check still holds (`tests/dashboard.test.ts`, `e2e/50-admin.spec.ts`). The sidebar groups in the **Current state** above describe the menu as it was when this plan was built.
