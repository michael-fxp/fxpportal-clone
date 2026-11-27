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

## PR B: My players with contact-free CV and video (portal 0.78.0)

### Migration 0081_player_partner_refs.sql (additive)

- `player_partners.ref`: a random 32-hex reference per assignment, filled for every existing row (`lower(hex(randomblob(16)))`), with a unique index. `setPlayerPartners` and `importPartners` set it on every new assignment (`newAssignmentRef`). It is the only player identifier a partner ever sees. Removing and adding an assignment again makes a new ref, so old links stop working.

### App

- `server/partner-portal.ts`: every read starts from the signed-in partner's own active `partners` row (`account_id`, not archived) and finds a player only by `ref`. Players with a deletion request (open or anonymised, #279) are left out.
- `PartnerPlayer` (`lib/partner-portal.ts`) is the allow-list: `ref`, name, position, age, passport (EU or Non-EU), level, and whether the CV and the video are ready. It is built field by field from D1 (`clubCard`, no GHL call); `ClubCardData` never leaves the server.
- `/partner`: every assignment (owner decision 3), with "CV not available" and "Video not ready" badges. `/partner/players/<ref>`: the facts, the CV in `CvPartnerViewer` and the video. A malformed, unknown or another partner's ref is 404.
- `GET /api/partner/players`, `GET /api/partner/players/<ref>/cv` (the confirmed partner copy from `partnerCv()`, else 503 "CV not available") and `GET /api/partner/players/<ref>/video` (the newest `done` final from R2 through `serveFootage`, with Range; else 404). All `partner.self`, same origin, `private, no-store`. An archived partner gets 403.
- Audit: `partner.cv_opened` and `partner.video_opened` (actor and affected = the partner account, metadata `{ ref }`), at most one per ref and kind every 10 minutes.
- `tests/partner-portal.test.ts` plants email, phone, WhatsApp, guardian, contact id and file key values and checks none reach the page HTML, the page props (RSC payload) or any partner API answer.

## PR C: opportunity form (portal 0.79.0)

### Migration

- `0082_partner_opportunities.sql` (additive): `partner_opportunities` (`partner_id` FK partners, `submitted_by`, `country`, `team` 1–80, `positions_json` 1–4 codes, `passport`, `kind`, `level_tier` with the `opportunities` lists, `offer` ≤200, `notes` ≤1000, `status` `submitted|published|declined`, `decline_reason` ≤500, `opportunity_id` FK opportunities, `decided_by`, `decided_at`, `created_at`), indexes on `(partner_id, created_at)` and `(status, created_at)`. Account ids carry no foreign key, so a later `account` rebuild needs no stash of this table. The Opportunities log keeps no team and no salary, so submissions have their own table.

### App

- `/partner/opportunities` (`partnerPage()`): the form (country, team, positions, passport, trial or signing, tier, offer, notes) and the partner's own submissions with their status (Under review, Published, Declined with the reason). Countries: the partner's countries when set, else any (owner decision 4); the server checks the same rule (`partnerOpportunitySchema`). The /partner home's Opportunities section links to it.
- `GET|POST /api/partner/opportunities`: `partnerGate` (exported from `server/partner-portal.ts`: same origin, active login, `partner.self`, active partner record) and `requireSameOrigin` on POST. At most 20 submissions per partner a day (429). A submission notifies admins and Recruitment staff in-app (`notifications.view` now includes the Recruitment hub).
- Opportunities log (`opportunities.manage`): "From partners" tagged "Partner: <name>". Publish opens the log's form prefilled (dated today; never the team or the offer); `PATCH /api/partner-opportunities/<id>` `{ action: "publish", opportunity }` inserts an open `opportunities` row in one batch with the status change, then runs the #267 alert as opening a staff row does. Decline asks for the reason the partner sees (`{ action: "decline", reason }`). A submission is decided once (409 after).
- Audit: `partner.opportunity_submitted`, `partner.opportunity_published`, `partner.opportunity_declined` (affected = the partner account). The activity log lists each step once from `partner_opportunities` (source `partner_opportunity`, type Opportunities, /activity only).
- Partners only ever see their own submissions: no staff name, no log id, no contact data.
- Claims ledger and contact provenance stay out until the owner confirms them.
