# Validation — v0.6.0

Performed before packaging:

- `node scripts/check-syntax.mjs` — all JavaScript syntax checks passed.
- `node scripts/smoke.mjs` — role/tab, route and feature smoke assertions passed.
- Fresh SQLite migration pass succeeded with migrations 0001 through 0005 plus `seed.sql`.
- Confirmed new `player_photos` and `personal_notes` tables are created.
- Confirmed payment last-reminder query filters to `payment_manual` reminder sends with a sending user.
- Confirmed Meetings is removed from all role navigation arrays and Notes is present for Admin, Jaden, Staff and Trainee.

Still recommended before client GitHub upload:

1. Run `npm install` locally.
2. Apply D1 migrations locally and seed.
3. Run `npm test` and `npm run syntax`.
4. Start `npm run dev` and click through every role.
5. Upload a player image and verify gallery rendering through the local R2 binding.
6. Type in Notes, refresh/restart local development, and confirm the note persists.
7. Click a manual payment **Send reminder** in a connected test environment and confirm Last reminder sent updates.
