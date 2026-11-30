# Plan: Closer role (onboarding form and profile only)

Add a third role, **Closer**, for people who enter new players and nothing else. A closer can open the onboarding form and submit it, and can open their own profile (Settings). Everything else stays admin-only or hub-gated as today (0022 for onboarding, 0007 for roles and hubs).

Status: built (26 Oct 2026), not committed and not deployed. Typecheck and lint pass; 131 portal tests pass (121 before, 10 added). Migration 0011 was run on a copy of the local database only. Not checked: the closer flow in a signed-in browser, and any copy of production data (see As built).

"Profile" is taken to mean the existing **Settings** page (theme, change password, own sign-in sessions). The portal has no separate profile page; confirm below.

1. **Role.** Add `closer` to `ROLES` in `src/lib/hubs.ts` (label "Closer") and to the role pickers (`role-hub-fields.tsx`, invite form, user detail, users table filter). A closer has no hubs: `effectiveHubs` returns `[]`, `validateHubs` does not apply, and the hub field is hidden and says "Closers do not use hubs", as for admins. The existing **Closers** hub is a staff workspace and is untouched.
2. **Migration `0011_closer_role.sql`.** `account.role` has `CHECK(role IN ('admin','staff'))` and SQLite cannot alter it, so rebuild `account` the way `0003` did: stash the child rows, rebuild with `CHECK(role IN ('admin','staff','closer'))`, restore, recreate the indexes. Today `session`, `invitations`, `auth_tokens`, `user_hub_access` and `sign_in_sessions` point at `account` (the `0003` stash list is out of date), and `account` now also carries `must_change_password` and `is_player_approver`, which the new table must keep. Do not edit applied migrations. Test on a copy of the local and production data first and keep a D1 backup before the deploy applies it. No existing account changes role.
3. **Access rules (server side, every request).**
   - Onboarding: `handleOnboarding` (`src/server/onboarding.ts`) accepts an active **admin or closer** who has changed the default password. Same-origin check, validation, upload limits and the rate limit stay. `submitted_by_*` already records who entered it.
   - Everything else stays admin-only or hub-gated and already rejects a closer because the role is not `admin`: Players, Player Approvals (queue, detail, decisions, receipt), Users, the players APIs and the player workflow. Add one test per area so this stays true.
   - A closer cannot approve, reject, view a receipt, or see other people's submissions. They get a confirmation after submitting and nothing more.
4. **Where the form lives.** The form is a tab on Players, which stays admin-only, so a closer needs their own entry. Make `/onboarding` a real page inside `(app)` that renders the existing `OnboardingForm` (replacing today's redirect for closers; admins keep the Players tab and `/onboarding` can render the form for them too). Add a sidebar item **Onboarding** (`adminOnly` becomes a role list: admin and closer) and a breadcrumb in `nav.ts`. Reuse the form, copy and review step unchanged.
5. **Landing page and navigation.** `buildNav` for a closer returns Onboarding and Settings only (no Dashboard, Players, Workspaces, Users). Signing in lands a closer on `/onboarding`; `/`, `/workspaces`, `/players`, `/player-approvals` and `/users` redirect them to `/onboarding` or `/forbidden` (match the existing admin-only pages). The navbar page search lists only these two pages.
6. **Profile.** `/settings` and its APIs (change password, own sign-in sessions) are already scoped to the signed-in user and work for any role; check that no check requires staff or admin. The first-password-change gate applies as for everyone.
7. **Users admin.** Admins can invite a user as Closer, change a user to or from Closer, and see the role in the users table. Role change signs the user out (as today) and is audited. The last-admin and approver safeguards are untouched; only an active admin can be the player approver.
8. **Tests and docs.** `hubs.test.ts` (closer has no hubs, `ROLES` order), `nav` (closer sees only Onboarding and Settings), `onboarding-api` (closer accepted; staff and signed-out still 403/401; default-password closer refused), `player-approvals-api` and players API tests (closer gets 403), `account-auth` (invite and sign-in as closer, role change revokes sessions), and a migration test that the rebuild keeps sessions, tokens, hub rows and the new columns. Check the closer's nav and form in the browser (light, dark, mobile). Update the README roles section, `0007` and `0022`.

**Done when:** an admin can invite a Closer; the closer signs in, lands on Onboarding, submits a player that goes to Player Approvals as pending, and can change their password and see their sessions in Settings; every other page and API answers them with a redirect or 403; staff and signed-out behaviour is unchanged.

**To confirm**
- "Profile" means Settings (password, theme, sign-in sessions). If you want a profile page with name or contact details, that is a separate small page and an edit API.
- Should a closer see a list of their own submissions and their status? The plan says no: the form and a confirmation only.
- Whether the Closers hub should be folded into this role later; this plan leaves it as it is.
- Whether a closer's default landing page should be Onboarding (proposed) or a minimal dashboard.

**Risks**
- The `account` rebuild is the only risky step; it deletes and restores child rows. It runs in the deploy, so test it on a production copy first.
- The role is a hard gate in many files (`role === "admin"` checks). A closer is rejected everywhere by default, which is the safe direction; the only place that opens up is onboarding.

## As built

**Answers to "To confirm", using the plan's proposals.** "Profile" is Settings. A closer sees no list of their own submissions. Landing page is `/onboarding`. The Closers hub is unchanged.

**What changed**
- `src/lib/hubs.ts`: `ROLES` is `admin`, `staff`, `closer`. `effectiveHubs` and `validateHubs` return no hubs for a closer. `ONBOARDING_ROLES` and `canOnboard` name the roles that may onboard.
- `migrations/0011_closer_role.sql`: rebuilds `account` with `CHECK(role IN ('admin','staff','closer'))`, keeping `must_change_password` and `is_player_approver` with their defaults and CHECK. Every table that references `account` is stashed and restored: `session`, `invitations`, `auth_tokens`, `player_profiles` and its `guardian_contacts`, `audit_events`, `legacy_credentials`, `sign_in_sessions` and `user_hub_access`. `user_hub_access` is dropped and recreated with its 0003 definition. The named indexes are recreated with `IF NOT EXISTS`. Migrations 0001-0010 are not edited.
- `src/server/onboarding.ts` (and the route comment): an active admin or closer who has finished the first password change may submit. Everything else keeps its checks and is refused before the body is read.
- `src/lib/nav.ts`: a new **Onboarding** item (admins and closers) and **Settings** for every role. Closers see only items that list the closer role, so their sidebar is Onboarding and Settings. Breadcrumb for `/onboarding`.
- `src/app/(app)/onboarding/page.tsx`: a real page that renders the existing form for admins and closers; other roles go to `/forbidden`. The Players tab is unchanged.
- `/` and `/workspaces` redirect a closer to `/onboarding`. `/players`, `/player-approvals` and `/users` already refuse everyone who is not an admin, so a closer goes to `/forbidden` there.
- `src/components/role-hub-fields.tsx` and `user-detail.tsx`: for a closer the hub field is replaced by "Closers do not use hubs." The role choice, the users table and the role filter include Closer. The invite and role-change APIs already accept the role.
- README (portal and root), plan 0007 and plan 0022 are updated with a note; this plan has these notes.

**Decisions**
- A closer's stored hub rows, if an earlier staff role left any, are ignored (`effectiveHubs` returns none). Moving back to staff replaces them, as it did before.
- Admins also see **Onboarding** in the sidebar, as the plan implies. The Players tab still works.
- The Players, Users and Player Approvals APIs were not changed. Their existing admin checks already refuse a closer; the tests now cover that.

**Tests**
- `tests/closer-access.test.ts` calls the real route handlers (Players list and suggestions, workflow, Users, approver flag, password reset, sessions, Player Approvals queue and detail, onboarding, sign-in history, Settings password change) with real sessions from the local D1 simulator. The Cloudflare context is supplied the way opennextjs provides it; no GHL call is made. It also covers an admin inviting a closer, the default-password sign-in, the first password change, and a role change signing the closer out.
- `tests/closer-role-migration.test.ts` runs migrations to 0010, seeds every table that references `account`, applies 0011, and checks rows, hub rows, sign-in history, the two account columns, the index list, the new role, the CHECK and defaults, and the cascades.
- Unit tests: roles and hubs (`hubs.test.ts`), navigation and breadcrumbs (`dashboard.test.ts`), the onboarding API for closers (`onboarding-api.test.ts`), the approvals API for a closer with and without the flag (`player-approvals-api.test.ts`), and the workflow gate (`player-workflow.test.ts`).

**Migration check on real data.** The local D1 file was copied to a temporary folder and 0011 was applied there with `sqlite3` and foreign keys on, in one transaction. Every row of the nine child tables and of `account` was identical before and after, the named indexes were unchanged, both account flags kept their values, no stash table was left, and `PRAGMA foreign_key_check` was empty. The real local file was not changed.

**Not done or not verified**
- Not committed, pushed, deployed, or applied to any remote D1. The production database was not copied or tested: the plan's production-copy step needs a D1 export and a backup before the deploy applies 0011.
- The closer flow was not checked in a browser (light, dark, mobile). The pages themselves are server components and are covered only by reading the code and by the route tests.
- Closers get two untitled sidebar groups (Onboarding, then Settings). This was not checked visually.
- Nothing was approved or sent to GHL.
