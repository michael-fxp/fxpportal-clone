# Plan: Rename Approved Players to Players, move the route, make Window plain text

Status: built, not deployed (portal 0.3.3); decisions made (see **Decisions**). See **As built**.

Three small changes to the admin page now called **Approved Players** (`/approved-players`, plan 0038):

1. Name: Approved Players becomes **Players** (sidebar, page h1, breadcrumb, search).
2. Route: `/approved-players` becomes **`/players`**.
3. Table: the **Window** column shows plain text instead of a (disabled) dropdown.

## Current state

- Sidebar item `Approved Players` (`href /approved-players`, admin-only, `src/lib/nav.ts`); page `(app)/approved-players/page.tsx`, h1 `Approved Players`; breadcrumb in `breadcrumbsFor`.
- `(app)/players/page.tsx` is the old address, a permanent redirect to `/approved-players` (`?section=onboarding` goes to `/closers/onboarding`).
- API `src/app/api/approved-players/` (`route.ts`, `facets`, `[id]/workflow`), called by `players-page.tsx` and `player-filters-modal.tsx`.
- Dashboard "Players" stat card links to `/approved-players`. Closers status tab `Approved Players` (`CLOSER_TABS`, `src/lib/closers.ts`) is a different list (the closer's approved submissions).
- `players-page.tsx` line 60: Window column renders `<Dropdown disabled>` (`Single` / `Double`), styled by `.players-window` in `globals.css`. It cannot be changed, so it only looks like a control.

## Design

- **Name:** sidebar label `Players`, h1 `Players`, breadcrumb Dashboard / Players. Icon `players` and admin-only stay. Header search: `players` now matches the page first.
- **Route:** page moves to `(app)/players/page.tsx` (admin check kept), replacing the old redirect file. `(app)/approved-players/` is deleted: **no redirect**, so `/approved-players` gives the 404 page. The old `/players?section=onboarding` redirect to the onboarding form goes too (`/players` now just opens Players). Update `nav.ts` href and active match, the dashboard card link, `tests/dashboard.test.ts`, `e2e/10-access.spec.ts`, `e2e/50-admin.spec.ts`, `e2e/80-approved-players.spec.ts` (rename to `80-players`), README.
- **API:** `src/app/api/approved-players/` moves to `src/app/api/players/`: `GET /api/players`, `GET /api/players/facets`, `POST /api/players/[id]/workflow`. No redirect. Callers: `players-page.tsx`, `player-filters-modal.tsx`, `tests/closer-access.test.ts`. `/api/closers/players` is a different route and stays.
- **Window column:** render `row.window` as text (`Single` / `Double`, dash when empty), no `Dropdown`, no `.players-window` rule, `WINDOWS` and the `Dropdown` import removed if unused. Column header and position unchanged.
- **Wording:** user-facing "Approved Players" in `onboarding-form.tsx`, `player-approval-detail.tsx`, comments and README becomes "Players" where it means this page. The Closers status tab `Approved Players` (`CLOSER_TABS`) keeps its name: it lists the closer's approved submissions, a different list.

## Todo

- [x] `nav.ts`: label, href, breadcrumb path and label, comments.
- [x] Move the page to `(app)/players/` (replace the redirect file); delete `(app)/approved-players/`; drop the `?section=onboarding` redirect.
- [x] Dashboard card link, other `/approved-players` links (search the repo).
- [x] API folder move to `api/players` and caller paths; search that nothing still says `/api/approved-players`.
- [x] Window cell as text; drop the dropdown code and CSS.
- [x] Tests: `dashboard.test.ts` (menu order, search, breadcrumb), `players-menu.test.ts`, `closer-access.test.ts` (if API moves), e2e specs.
- [x] README, plan references, `PLAN_STATUS.md` row 0064; bump portal version; `pnpm run check`.

## Acceptance

1. Admin sidebar shows `Players`; the page h1 and breadcrumb say Players; `/players` opens it.
2. `/approved-players` and `/api/approved-players` are gone (404); `/api/players` serves the list.
3. Window shows plain text, nothing in the table opens a dropdown except the Actions menu.
4. Closers and staff menus are unchanged; non-admins still reach `/forbidden`.

## To confirm

None; all answered.

## Decisions

| Question | Decision |
|---|---|
| API path | Rename to `/api/players`, no redirect |
| Old address `/approved-players` | No redirect (404) |
| Closers status tab "Approved Players" | Keep the name |
| Window cell | Plain text like the other columns (`Single` / `Double`, dash when empty) |

## As built

- `nav.ts`: item `Players` at `/players`; breadcrumb Dashboard / Players. Page `(app)/players/page.tsx` (h1 `Players`) replaces the old redirect; `(app)/approved-players/` deleted, so `/approved-players` is a 404 (the old `?section=onboarding` redirect is gone too).
- API folder moved to `src/app/api/players/` (list, facets, workflow); callers `players-page.tsx`, `player-filters-modal.tsx`, `tests/closer-access.test.ts` updated; nothing says `/api/approved-players` any more.
- Window column renders `row.window || dash`; `WINDOWS`, the `Dropdown` import and `.players-window` removed. New test in `tests/players-menu.test.ts`.
- Wording: the onboarding form, the closers onboarding page, the approval dialog message, comments and README say Players. The Closers status tab `Approved Players` is unchanged (decided).
- e2e: `80-approved-players.spec.ts` renamed `80-players.spec.ts`; `10-access`, `50-admin` updated (50 now expects 404 at `/approved-players`).
- Portal version 0.3.2 to 0.3.3. `pnpm run check` passes (313 portal, 70 engine, 94 design system).
