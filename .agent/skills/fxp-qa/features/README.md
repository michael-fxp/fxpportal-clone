# Portal feature map

Maintained source for fxp-qa walks. Read before writing a walk; use the matching feature file as the recipe. Only `sign-in.md` and `users.md` drives are proven (2026-12-15, Linux, no-key mode); other files give routes and proof but their locators are unproven: confirm with `page.getByRole` + a screenshot, then mark proven here.

## Baseline

- Portal at `http://localhost:3000` (Next dev, `apps/portal`), local D1 `portal-db-local` migrated.
- Throwaway admin `qa-admin@example.test` from `bootstrap:admin` (SKILL.md orchestrator step 2).
- Browser on CDP `127.0.0.1:9222`, dark mode (`page.emulateMedia({ colorScheme: "dark" })`).
- Fresh DB has no players, closers, partners or parents: create them through the UI as admin (Users → Invite user) or the repo's `verify:*-seed` scripts; say which in the report.

## Roles (`src/lib/hubs.ts`; landings: `src/server/dashboard.ts` `dashboardRedirect`, `src/server/account-auth.ts`)

| Role | Lands on | Reaches |
|---|---|---|
| admin | `/` dashboard | every hub: Players, Onboard Player, Approvals, CV Review, Videos, Editing, Partners, Messages, Opportunities, Check-ins, Results, Window Dates, Line library, Users, Settings |
| staff | `/` | hubs stored on the account (Creatives, Recruitment, Highlight Editors, Administration); no Closer dashboard |
| closer | `/closers` | Closers hub, Onboarding (submit a player) |
| player | `/player/home` | `/player/*`: check-in, market, membership, messages, opportunities, profile; payment flow `/player/agreement`, `/player/payment` |
| parent | `/parent` | read-only view of linked children |
| partner | `/partner` | opportunities, player cards `/partner/players/[ref]`, settings |

Public: `/login`, `/accept-invite`, `/reset-password`, `/change-password`, `/launch`, `/pay/[token]`, `/privacy` (redirects to futxperform.com/pages/privacy-policy), `/terms`, `/cv/[slug]`, `/card/[id]`.

## Driving conventions

- Role locators (`getByRole`, `getByLabel`) over CSS; login form is the exception (`input[name="email"]`, `input[name="password"]`, button `Sign in`).
- `waitForLoadState("networkidle")` or `expect` before each capture; first hit of a route compiles (1-2 s).
- Unauthenticated `(app)` route → 307 to `/login`: normal.
- Header has `Go to page` (`/`) and notifications bell; `/api/notifications?limit=5` polls on every page.

## Features

- [Sign in](./sign-in.md): email + password login, landing per role, wrong password.
- [Users](./users.md): list, search, invite user, edit role/hubs.
- [Onboarding](./onboarding.md): admin/closer submits a player for approval.
- [Approvals](./approvals.md): admin reviews submitted players.
- [Player home](./player-home.md): player's own hub.
