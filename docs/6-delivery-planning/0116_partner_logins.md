# 0116 Partner logins (issue #268)

Spec: the Technical Writer's acceptance criteria and the owner and Senior Developer decisions on issue #268 (27 Nov 2026). Three PRs, in order A, B, C.

## PR A: partner role, invites, session gate and countries (portal 0.77.0)

### Migration 0079_partner_role.sql (hard to undo)

- Rebuilds `account` so its role CHECK allows `partner`. The CHECK stays (owner decision). All 21 columns keep their types, defaults and CHECKs.
- A DROP of `account` cascades into, or nulls, the rows that point at it. So the migration sets aside, empties and restores every table in the account foreign-key closure. The closure was read with `pragma_foreign_key_list` on a build of 0001 to 0078. It has 37 tables, not 29: 30 reference `account` directly, 7 reference those.
  - Direct (30): session, invitations, auth_tokens, credential, legacy_credentials, user_hub_access, sign_in_sessions (SET NULL), audit_events, player_profiles, player_account_contacts, parent_links, player_stages, player_stage_history, player_markets, club_feedback, player_extra_clips, opportunity_requests, opportunity_request_pauses, opportunity_alerts, message_threads, announcement_recipients, privacy_consents, deletion_requests, partners, player_views, welcome_pack_versions, checkins, checkin_events, checkin_holds, checkin_final_notices.
  - Through those (7): guardian_contacts, messages, opportunity_responses, deletion_request_events, player_partners, welcome_pack_sends, checkin_answers.
- `account` has only automatic indexes. Child tables are emptied, not dropped, so their indexes and foreign keys stay. There are no triggers or views.
- `tests/partner-role-migration.test.ts` reads the closure from the database and fails when the migration misses a table or restores a child before its parent. It also seeds a row in every linked table, applies 0079 and checks that every row, index, foreign key and account column is unchanged.

### Production procedure (owner only, never from a PR)

1. Take a D1 Time Travel bookmark (`wrangler d1 time-travel info <db>`) and an export (`wrangler d1 export <db> --remote`).
2. Apply on staging first. Compare the row count of `account` and of each of the 37 linked tables before and after.
3. Apply on production the same way.
4. Rollback: restore the bookmark (`wrangler d1 time-travel restore <db> --bookmark=<bookmark>`). Every write after the bookmark is lost.

### Migration 0080_partner_countries.sql (additive)

- `partner_countries(partner_id, country, created_at, created_by)`, primary key `(partner_id, country)`, country two upper-case letters.

### App

- Role `partner` (`lib/hubs.ts`): no hubs, not in `MANAGED_ROLES`. `partner.self` in `lib/permissions.ts`; a partner may do nothing else.
- Session gate (`server/account-auth.ts`): a partner session is no session unless the caller passes `allowPartner`, the same pattern as `allowParent`. The flags are separate. Only `/partner` and the `(app)` layout pass it; the layout sends a partner to `/partner`.
- `/partners` (admin, `partners.manage`): Invite login (name, email), Resend invite, Countries, and Countries and Login columns. Invite makes the `partner` account and sets `partners.account_id` in one batch, then emails a 7-day set-password link through the player-invite mailer. If the email does not go, the account and link are removed. Archiving a partner disables its login, revokes its links and ends its sessions. Restoring does not enable it.
- Accepting the invite signs the partner in and sends them to `/partner`, a placeholder that says what comes next.
- Users: a partner login has Resend invite (the partner email) and a fixed role. Activity log: `actorRole` partner shows as "Partner". Audit: `partner.invited`, `partner.countries_set`, `invitation.resent`, `partner.updated` with `loginDisabled`.

## PR B: My players (next)

`/partner` list and detail, contact-free CV and final video through partner-only routes, a random per-assignment `ref` on `player_partners`. Partners never see GHL contact ids, emails or phones.

## PR C: opportunity form (next)

`/partner/opportunities`, `partner_opportunities`, the admin "From partners" list.
