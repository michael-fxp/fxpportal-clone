# Plan: Closer Management workspace and access role

Add a second closer workspace, **Closer Management**, to the workspace chooser and to **Hub access** in User Details. The existing **Closers** hub stays the closer-facing workspace (register players, track sales, follow approvals); this one is for staff who manage closers (sales review, commissions, invoices; see 0021 §02–05). The name, key and description below are a proposal to confirm before building.

1. **Define the hub.** Add `{ key: "closer_management", label: "Closer Management", description: "Review closer sales, approvals, commissions and invoices." }` to `HUBS` in `src/lib/hubs.ts`, after Closers. Hub keys are free text in `user_hub_access.hub`, so no schema change; `validateHubs`, the invite form, User Details and the users table pick the new hub up from `HUBS`/`hubOptions`.
2. **Access rules.** Admins get it implicitly (as for every hub). Staff get it only when an admin selects it: **no backfill** of existing staff (least access), unlike migration 0003. A new staff account still defaults to every hub when none is chosen, so it includes this one; say if that default should exclude it. The change applies on the user's next request, as hub edits do today (role and hub changes already revoke sessions).
3. **Workspace chooser and sidebar.** The tile appears on `/workspaces` for users with the hub, marked "Not connected yet" until the pages exist. Add a disabled "Soon" sidebar item bound to the hub (`src/lib/nav.ts`) so access is visible; no page, API or data in this plan.
4. **User Details.** The new hub appears in **Hub access** (multi-select chips) for staff and is listed on the users table; admins still show "Admins have every hub". Saving writes `user_hub_access`, audits `user.hubs_changed` with before and after, and keeps the "at least one hub for staff" rule.
5. **Verify and document.** Update `tests/hubs.test.ts` (known key, order, staff can select it, unknown keys refused, admin implicit) and a user-hub API test; check the chip in light, dark and mobile; update the README hub list and `0007_admin_staff_roles_hub_access.md`. No migration is needed; the deploy has nothing to apply.

**Done when:** an admin can give a staff user **Closer Management** in User Details, that user sees the workspace tile and sidebar item (and others do not), and the change is audited.

**To confirm:** the hub name and description; whether new staff should default to it; whether staff who currently hold every hub should be given it.
