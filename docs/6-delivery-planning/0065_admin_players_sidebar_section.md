# Plan: One Players section in the admin sidebar; Player Approvals becomes Approvals

Status: built, not deployed (portal 0.3.5); decisions made (see **Decisions**). See **As built**.

Admin sidebar changes (builds on plans 0053, 0064):

1. **Onboard Player** appears in the admin sidebar, above Player Approvals.
2. **Onboard Player, Approvals and Players** form one sidebar section.
3. **Player Approvals** is renamed **Approvals**, and its route changes with it.

## Current state

- Admin sidebar (`src/lib/nav.ts`): untitled group `Dashboard`, `Player Approvals` (`/player-approvals`, badge = pending count); then an untitled group `Players`, Assets, Requests, Partners, Messages. Admins have no `Onboard Player` item (the Closers group is hidden for them, plan 0053).
- Closers group (closers only): Dashboard, `Onboard Player` (`/closers/onboarding`), My Players, `Player Approvals` (`/player-approvals`, read only).
- `/closers/onboarding` is one page for admins and closers (`canOnboard`); `/onboarding` is an old redirect to it (keeps `?from=`). Back links on that page and in `onboarding-form.tsx` go to `/closers` (Closer Dashboard), which admins do not see.
- Pages: `(app)/player-approvals/` (list, `[id]` review). API: `src/app/api/player-approvals/` (list, `[id]`, `[id]/receipt`, `[id]/decision`). New-submission emails link to `/player-approvals/<id>` (`reviewUrl`, `src/lib/approval-notice.ts`); existing emails in inboxes keep the old link.

## Design

- **Admin sidebar:** `Dashboard` alone; then one section with `Onboard Player` (icon `user-plus`), `Approvals` (icon `check-circle`, pending badge), `Players` (icon `players`); then Assets, Requests, Partners, Messages as they are. Order inside the section: Onboard Player, Approvals, Players. Admin sees all three; no one else gains an item.
- **Section title:** none. The section is an untitled group (like the Dashboard group), set apart by the divider. Closers and staff menus keep their layout; `Approvals` is the closer's last Closers item.
- **Rename:** label `Approvals` in the sidebar, page h1, breadcrumb (`Dashboard / Approvals`, `... / Review`), back link on the review page, onboarding form copy ("goes to Approvals"), header search, README. The word "approval" elsewhere (decisions, statuses) is unchanged.
- **Routes:** page `/player-approvals` becomes `/approvals` (`/approvals/[id]`); API `/api/player-approvals` becomes `/api/approvals` (list, `[id]`, `receipt`, `decision`), no redirect (as plan 0064). `reviewUrl` and the email text use `/approvals/<id>`. Old email links to `/player-approvals/<id>` will 404 (decided). Onboard Player moves to **`/onboarding`**: the page replaces the old redirect file, `(app)/closers/onboarding/` is deleted, and `/closers/onboarding` is a 404 like the other old addresses. `?from=<id>` is kept on the new address.
- **Onboarding page for admins:** back link and breadcrumb point to Players for an admin, to the Closer Dashboard for a closer (the page already knows the role). Breadcrumb: `Dashboard / Players / Onboard Player` for admins; closers unchanged.
- **Access rules unchanged:** `canViewApprovals`, `canOnboard`, closer own-rows rules, `/forbidden` redirects. Only names and paths move.
- Tests and docs to touch: `tests/dashboard.test.ts` (menu order, search, breadcrumbs), `closer-access`, `player-approvals-api`, `player-approver`, `approval-ui`, `approval-submission` (email link), `closer-dashboard-ui` (route list), e2e `10-access`, `20-dashboard`, `50-admin`, `70-approval`, `75-closer-approval`, `support/page.ts`; README sections "Player Approvals" and onboarding; `PLAN_STATUS.md`. Historical plans (0018, 0022 ...) keep their old names.

## Todo

- [x] `nav.ts`: admin section (Onboard Player, Approvals, Players), label `Approvals`, hrefs, breadcrumbs, comments.
- [x] Move `(app)/player-approvals/` to `(app)/approvals/`; move `api/player-approvals/` to `api/approvals/`; update callers (`player-approvals-page.tsx`, `player-approval-detail.tsx`, `receipt` URLs, `reviewUrl`, the duplicate-submission `reviewPath` in `onboarding.ts`, `closer-players.tsx`).
- [x] Move the form page to `(app)/onboarding/` (replace the redirect file), delete `(app)/closers/onboarding/`, update every `/closers/onboarding` link (`closer-players.tsx`, `closer-player-view.tsx`, `player-approvals-page.tsx`, `nav.ts`, tests); admin back link and breadcrumb to Players.
- [x] Wording: "Player Approvals" becomes "Approvals" in UI text, onboarding copy, comments, README.
- [x] Search that nothing still says `/player-approvals`, `/api/player-approvals` or `/closers/onboarding`.
- [x] Tests and e2e as listed; bump portal version; `PLAN_STATUS.md` row 0065; `pnpm run check`; browser check with `fxp-verify-behavior`.

## Acceptance

1. Admin sidebar: Dashboard; then one untitled section Onboard Player, Approvals (with pending badge), Players, in that order.
2. `Approvals` opens `/approvals` and `/approvals/<id>`; the h1, breadcrumb and back link say Approvals; `/api/approvals` serves the data; `/player-approvals`, `/api/player-approvals` and `/closers/onboarding` are 404.
3. Onboard Player opens `/onboarding` for an admin and a closer; its back link goes to Players; a submission still lands in Approvals pending.
4. Closer and staff menus keep their layout (closers see `Approvals` as the label); non-admins still reach `/forbidden` where they did before.
5. New notification emails link to `/approvals/<id>`.

## To confirm

None; all answered.

## Decisions

| Question | Decision |
|---|---|
| Old page addresses `/player-approvals`, `/player-approvals/<id>` | No redirect (404); old emails break |
| Onboard Player route | `/onboarding` (shared by admins and closers). `/closers/onboarding` gets no redirect (same rule as the line above; the recommended option had a redirect, say if you want one) |
| Section title | None (untitled group) |
| Closers menu label | `Approvals` everywhere |

## As built

- `nav.ts`: Dashboard group holds Dashboard only; a new untitled admin-only group holds Onboard Player (`/onboarding`), Approvals (`/approvals`, pending badge) and Players (`/players`); Players left the last group. The Closers group (closers only) now says Approvals and points at `/onboarding` and `/approvals`. `breadcrumbsFor(pathname, role?)`: `/onboarding` is `Dashboard / Players / Onboard Player` for an admin, unchanged for a closer; `PortalShell` passes the role.
- Pages `(app)/approvals/` and `(app)/onboarding/` (the form, moved from `closers/onboarding/`, replacing the old redirect file); API `src/app/api/approvals/`. Nothing at the old addresses, no redirects. `/closers/onboarding` is not a 404 page: it falls to the closer player page (`/closers/[id]`), which shows "Player not found" and no form. Files such as `lib/player-approvals.ts` and `player-approvals-page.tsx` keep their names (internal only).
- The onboarding page and form take a `back` link: Back to Players for an admin, Back to Closer Dashboard for a closer.
- Wording: "Player Approvals" is "Approvals" in UI text, comments, tests and README; "Player Approver" (the role flag) is unchanged. `reviewUrl` and the duplicate-submission `reviewPath` use `/approvals/<id>`.
- Tests: `dashboard.test.ts` (admin section, badge, search, breadcrumbs, old files absent), the API tests use `/api/approvals`; e2e `10-access`, `20-dashboard`, `50-admin` (admin sidebar order, old addresses 404), `70-approval`, `75-closer-approval`, `support/page.ts`.
