# Admin / Staff roles and hub access

Status: implemented and verified locally (migration run on a copy and on the local database; API and forms exercised in a signed-in browser). The staging and production migrations are not applied. The three clarification choices below are confirmed.

Update (plan 0026): a third role, `closer`, was added (migration `0011_closer_role.sql`). `ROLES` is now `admin`, `staff` and `closer`, so the "two roles only" decision below is superseded. A closer has no hubs and sees only Onboarding and Settings. See [0026](0026_closer_role.md).

## Decisions

- **Two roles only: `admin` and `staff`.** Existing `player_guardian`, `coach`, `partner` and `closer` accounts become `staff`. Guardian and date-of-birth handling leaves the portal forms.
- **Hub access** is a multiple-selection dropdown on the invite and edit forms. **All hubs are selected by default.**
- **Storage:** a join table `user_hub_access (user_id, hub)`. The fixed hub list lives in code, not in the database.
- **Admin always has every hub.** The dropdown is locked for admins. Staff choose their hubs.
- **Enforcement:** the portal filters the workspace chooser and puts the user's hub list in the session, so each hub app can enforce it later. The portal does not gate hub routes itself yet.

Hubs, from the Operations hub and Email access screens: Affiliates, Highlight Editors, Player Management, Closers, Creatives, Administration, Recruitment. Keys are stable snake-case ids (`affiliates`, `highlight_editors`, ...).

## Implementation

1. **Shared definitions.** Add `src/lib/hubs.ts` (shared with the client forms) with the hub keys and labels, `ROLES = ["admin", "staff"]`, and helpers: `allHubs`, `validateHubs` (known keys only, at least one for staff) and `effectiveHubs(role, stored)` (admin returns all). Replace every `ROLES` / `roleNames` / `ROLE_OPTIONS` copy with these.
2. **Migration `0003_roles_hub_access.sql`.** Do not edit applied migrations.
   - Rebuild `account` with `CHECK(role IN ('admin','staff'))`, because SQLite cannot alter a CHECK. Map `admin` to `admin` and every other role to `staff`. Keep ids, hashes, sessions and invitations.
   - Create `user_hub_access (user_id, hub, PRIMARY KEY (user_id, hub))` and backfill every existing staff account with all hubs, so nobody loses access.
   - Leave the `player_profiles` and `guardian_contacts` tables in place for now; retire them in a later migration once nothing reads them.
   - The migration stashes the child tables, rebuilds `account`, then restores them, because dropping `account` would cascade-delete sessions, invitations and tokens. Test on a copy of the database first and keep a backup; production applies only after the same run passes. One INSERT per hub is used because D1 limits compound SELECT terms.
3. **API.** `POST /api/users` and `PATCH /api/users/[id]` accept `role: admin | staff` and `hubs: string[]`. Validate on the server (admin ignores the list; staff defaults to all when it is omitted). Write the role and hub rows in one `batch`. Audit `user.hubs_changed` with before and after. Hub or role changes revoke the user's sessions, as role changes do now. Keep the last-active-admin safeguard: an admin cannot be demoted to staff if they are the last one. Remove guardian validation and `age.ts` use from these routes. `GET /api/users` returns hubs for each row.
4. **Session and chooser.** Add `hubs` to the session payload via `effectiveHubs`. The workspace chooser (the new `/` page) shows only the user's hubs; other tiles are hidden. Only Administration is linked (admins, to `/users`); the other tiles read "Not connected yet" until those hubs exist. Show "Contact your administrator" when a staff user has none.
5. **UI** (`invite-form.tsx`, `user-actions.tsx`, `users-page.tsx`, `user-detail.tsx`).
   - Replace the five-way radio group with an Admin / Staff radio group.
   - Add a Hub access `SelectionDropdown` (multiple, with chips) with all hubs preselected. For Admin it shows all, disabled, with a short "Admins have every hub" note. Switching to Staff restores the last choice.
   - Add a Hub access column on the users table: chips for the first two hubs and "+N", or "All hubs" when every hub is selected. The role filter lists Admin and Staff.
   - Remove the guardian and date-of-birth fields from the invite form and the detail page.
6. **Bootstrap, docs and tests.** `bootstrap:admin` creates an admin with all hubs. Update the README and the earlier plans that name the five roles. Tests: hub validation and `effectiveHubs`; the migration maps roles and backfills hubs; the API rejects unknown hubs, an empty staff list and demoting the last admin; the chooser filter.
7. **Verify.** Typecheck, lint, tests and build. In a signed-in browser: invite staff with all hubs and with a subset, edit hubs, confirm the chooser changes and sessions are revoked, confirm admin's dropdown is locked, and check desktop and mobile widths.

## Out of scope

- Enforcing hub access inside the hub apps and routes (each hub reads `hubs` from the session in its own work).
- Editable hub definitions in the database, and per-hub roles.
- Importing the existing Email access list; that is a separate data migration.

## Risks

- The `account` rebuild touches live credentials: run it on a copy first and keep a backup.
- Collapsing roles removes the guardian requirement for players under 16. Confirm that player accounts no longer sign in to the portal before the migration reaches production.
