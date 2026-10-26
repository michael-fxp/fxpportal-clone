# Plan: Hub access on every user's detail page, and drop the Closer Dashboard line

Follow-up to `0031`. User Details (`/users/<id>`) shows a Hub access field only for admins (locked, every hub) and staff (editable). A closer sees the note "Closers do not use hubs." and the line "Closer Dashboard: Yes, Closer role." This plan shows hub access for every role and removes that line.

Status: built (26 Oct 2026). See **As built** at the end. Open questions answered by the owner on 26 Oct 2026 (see Decisions).

1. **Show Hub access for closers (0.5 day).** Replace the "Closers do not use hubs" note in `user-detail.tsx` and `role-hub-fields.tsx` (invite form) with the same Hub access field, locked for closers like it is for admins, with help text "Closers always have the Closers workspace." Admins keep every hub, locked. Staff stay editable and still cannot be given Closers (`0031`).
2. **Make the closer's hub real (0.5 day).** Today a closer has no hubs and `/workspaces` special-cases them to show the Closers tile. Change `effectiveHubs` in `src/lib/hubs.ts` so a closer's hubs are `["closers"]`, derived from the role and not stored in `user_hub_access` (no migration). The session then reports `hubs: ["closers"]`, the Workspaces special case goes away, and the users table keeps showing no hub chip for a closer (see Decisions). `validateHubs` still ignores any requested list for a closer, and staff still cannot be given `closers`.
3. **Remove the line (0.25 day).** Delete "Closer Dashboard: Yes, Closer role." from User Details and the invite form, and remove `closerDashboardAccess` from `hubs.ts` (the rule itself, `canUseCloserDashboard`, stays). The Closer Dashboard column in the users table stays.
4. **Tests and docs (0.25 day).** Update `hubs.test.ts` (closer hubs are `["closers"]`, still none stored), `closer-access.test.ts` and `account-auth.test.ts` (closer session hubs, no `user_hub_access` rows for a closer), and the nav test. Check User Details for an admin, a staff user and a closer, and the invite form, in the browser at desktop and 390 px. Update the README roles paragraph, `0031` (As built) and `PLAN_STATUS.md`.

**Done when:** User Details and the invite form show Hub access for admin, staff and closer; the closer's is locked to Closers and not editable; the "Closer Dashboard: Yes, Closer role" line is gone; closers still land on `/closers` and see the Closers tile; staff still cannot be given Closers.

## Decisions (owner, 26 Oct 2026)

- The closer's Hub access is **locked** (shown as Closers, cannot be changed), like the admin's.
- The **Closer Dashboard** column stays in the users table.
- **No Closers chip** in the users table: the Hub access column keeps its current look for a closer (the muted "No hubs"), so `hubSummary` in `users-page.tsx` special-cases the closer role because `effectiveHubs` now returns `["closers"]` for it.

**To confirm**
- The users table will say "No hubs" for a closer while User Details shows Closers locked. If that reads as contradictory, show a dash instead.

## As built

- `effectiveHubs` returns `["closers"]` for a closer (derived, not stored; no migration). `closerDashboardAccess` and the "Closer Dashboard: Yes, Closer role" line are gone; `canUseCloserDashboard` stays.
- Hub access shows for every role in User Details and the invite form: locked to every hub for admins, locked to Closers for closers (new `allHubOptions` in `src/lib/hubs.ts`), editable for staff. The `/workspaces` closer special case is removed; the Closers tile now comes from the hub.
- Users table: the Closer Dashboard column stays; a closer's Hub access cell still reads "No hubs" (no Closers chip), as decided.
- Tests updated (`hubs`, `closer-access`); 159 portal tests pass, typecheck and lint clean.
- Checked in the browser (local, DOM readings, no screenshots): User Details for the test closer shows Hub access locked on Closers with no Closer Dashboard line; the invite form shows the same for the Closer role; the users table shows "No hubs" and Yes for closers; the closer's Workspaces shows one tile, Closers, linking to `/closers`. Not checked: dark mode, 390 px, screenshots.
