-- Issue #268 (plan 0116), slice A: the account role 'partner' for placement partners. HARD TO UNDO: see the production procedure below.
-- SQLite cannot alter a CHECK constraint, so `account` is rebuilt as 0011, 0018 and 0039 did. A DROP of `account` would cascade into, or null, rows that point at it,
-- so every table in the account foreign-key closure is set aside first, emptied (children first), and restored after the rebuild (parents first).
-- The closure was read from pragma_foreign_key_list on a build of 0001..0078 (tests/partner-role-migration.test.ts re-reads it and fails if a table is missing here):
--   30 tables that reference account(id) directly: session, invitations, auth_tokens, credential, legacy_credentials, user_hub_access, sign_in_sessions, audit_events, player_profiles, player_account_contacts, parent_links, player_stages, player_stage_history, player_markets, club_feedback, player_extra_clips, opportunity_requests, opportunity_request_pauses, opportunity_alerts, message_threads, announcement_recipients, privacy_consents, deletion_requests, partners, player_views, welcome_pack_versions, checkins, checkin_events, checkin_holds, checkin_final_notices.
--   7 that reference those: guardian_contacts, messages, opportunity_responses, deletion_request_events, player_partners, welcome_pack_sends, checkin_answers.
-- The new table keeps all 21 columns (the 18 of 0039 plus notification_sound, is_vat_reviewer and whatsapp) with the same types, defaults and CHECKs; only the role list grows.
-- account has only its automatic indexes (primary key and email UNIQUE), which the definition recreates. Child tables are emptied, not dropped, so their indexes stay.
-- There are no triggers or views. Rows copy unchanged.
-- Production (owner only, never from a PR): take a D1 Time Travel bookmark and a wrangler d1 export, apply on staging first and compare row counts per table,
-- then apply on production. Rollback = restore the bookmark (writes after it are lost).
PRAGMA defer_foreign_keys=on;
CREATE TABLE _stash_session AS SELECT * FROM session;
CREATE TABLE _stash_invitations AS SELECT * FROM invitations;
CREATE TABLE _stash_auth_tokens AS SELECT * FROM auth_tokens;
CREATE TABLE _stash_credential AS SELECT * FROM credential;
CREATE TABLE _stash_legacy_credentials AS SELECT * FROM legacy_credentials;
CREATE TABLE _stash_user_hub_access AS SELECT * FROM user_hub_access;
CREATE TABLE _stash_sign_in_sessions AS SELECT * FROM sign_in_sessions;
CREATE TABLE _stash_audit_events AS SELECT * FROM audit_events;
CREATE TABLE _stash_player_profiles AS SELECT * FROM player_profiles;
CREATE TABLE _stash_guardian_contacts AS SELECT * FROM guardian_contacts;
CREATE TABLE _stash_player_account_contacts AS SELECT * FROM player_account_contacts;
CREATE TABLE _stash_parent_links AS SELECT * FROM parent_links;
CREATE TABLE _stash_player_stages AS SELECT * FROM player_stages;
CREATE TABLE _stash_player_stage_history AS SELECT * FROM player_stage_history;
CREATE TABLE _stash_player_markets AS SELECT * FROM player_markets;
CREATE TABLE _stash_club_feedback AS SELECT * FROM club_feedback;
CREATE TABLE _stash_player_extra_clips AS SELECT * FROM player_extra_clips;
CREATE TABLE _stash_opportunity_requests AS SELECT * FROM opportunity_requests;
CREATE TABLE _stash_opportunity_responses AS SELECT * FROM opportunity_responses;
CREATE TABLE _stash_opportunity_request_pauses AS SELECT * FROM opportunity_request_pauses;
CREATE TABLE _stash_opportunity_alerts AS SELECT * FROM opportunity_alerts;
CREATE TABLE _stash_message_threads AS SELECT * FROM message_threads;
CREATE TABLE _stash_messages AS SELECT * FROM messages;
CREATE TABLE _stash_announcement_recipients AS SELECT * FROM announcement_recipients;
CREATE TABLE _stash_privacy_consents AS SELECT * FROM privacy_consents;
CREATE TABLE _stash_deletion_requests AS SELECT * FROM deletion_requests;
CREATE TABLE _stash_deletion_request_events AS SELECT * FROM deletion_request_events;
CREATE TABLE _stash_partners AS SELECT * FROM partners;
CREATE TABLE _stash_player_partners AS SELECT * FROM player_partners;
CREATE TABLE _stash_player_views AS SELECT * FROM player_views;
CREATE TABLE _stash_welcome_pack_versions AS SELECT * FROM welcome_pack_versions;
CREATE TABLE _stash_welcome_pack_sends AS SELECT * FROM welcome_pack_sends;
CREATE TABLE _stash_checkins AS SELECT * FROM checkins;
CREATE TABLE _stash_checkin_answers AS SELECT * FROM checkin_answers;
CREATE TABLE _stash_checkin_events AS SELECT * FROM checkin_events;
CREATE TABLE _stash_checkin_holds AS SELECT * FROM checkin_holds;
CREATE TABLE _stash_checkin_final_notices AS SELECT * FROM checkin_final_notices;
DELETE FROM checkin_final_notices;
DELETE FROM checkin_holds;
DELETE FROM checkin_events;
DELETE FROM checkin_answers;
DELETE FROM checkins;
DELETE FROM welcome_pack_sends;
DELETE FROM welcome_pack_versions;
DELETE FROM player_views;
DELETE FROM player_partners;
DELETE FROM partners;
DELETE FROM deletion_request_events;
DELETE FROM deletion_requests;
DELETE FROM privacy_consents;
DELETE FROM announcement_recipients;
DELETE FROM messages;
DELETE FROM message_threads;
DELETE FROM opportunity_alerts;
DELETE FROM opportunity_request_pauses;
DELETE FROM opportunity_responses;
DELETE FROM opportunity_requests;
DELETE FROM player_extra_clips;
DELETE FROM club_feedback;
DELETE FROM player_markets;
DELETE FROM player_stage_history;
DELETE FROM player_stages;
DELETE FROM parent_links;
DELETE FROM player_account_contacts;
DELETE FROM guardian_contacts;
DELETE FROM player_profiles;
DELETE FROM audit_events;
DELETE FROM sign_in_sessions;
DELETE FROM user_hub_access;
DELETE FROM legacy_credentials;
DELETE FROM credential;
DELETE FROM auth_tokens;
DELETE FROM invitations;
DELETE FROM session;
CREATE TABLE account_new (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  emailVerified INTEGER NOT NULL DEFAULT 0,
  image TEXT,
  role TEXT NOT NULL DEFAULT 'staff' CHECK(role IN ('admin','staff','closer','player','parent','partner')),
  status TEXT NOT NULL DEFAULT 'invited' CHECK(status IN ('invited','active','disabled')),
  banned INTEGER DEFAULT 0,
  banReason TEXT,
  banExpires TEXT,
  createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  password_hash TEXT,
  password_reset_required INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  is_player_approver INTEGER NOT NULL DEFAULT 0 CHECK (is_player_approver IN (0,1)),
  lastActiveAt TEXT,
  is_funds_reviewer INTEGER NOT NULL DEFAULT 0,
  notification_sound INTEGER NOT NULL DEFAULT 1,
  is_vat_reviewer INTEGER NOT NULL DEFAULT 0,
  whatsapp TEXT
);
INSERT INTO account_new (id,name,email,emailVerified,image,role,status,banned,banReason,banExpires,createdAt,updatedAt,password_hash,password_reset_required,must_change_password,is_player_approver,lastActiveAt,is_funds_reviewer,notification_sound,is_vat_reviewer,whatsapp)
  SELECT id,name,email,emailVerified,image,role,status,banned,banReason,banExpires,createdAt,updatedAt,password_hash,password_reset_required,must_change_password,is_player_approver,lastActiveAt,is_funds_reviewer,notification_sound,is_vat_reviewer,whatsapp FROM account;
DROP TABLE account;
ALTER TABLE account_new RENAME TO account;
INSERT INTO session SELECT * FROM _stash_session;
INSERT INTO invitations SELECT * FROM _stash_invitations;
INSERT INTO auth_tokens SELECT * FROM _stash_auth_tokens;
INSERT INTO credential SELECT * FROM _stash_credential;
INSERT INTO legacy_credentials SELECT * FROM _stash_legacy_credentials;
INSERT INTO user_hub_access SELECT * FROM _stash_user_hub_access;
INSERT INTO sign_in_sessions SELECT * FROM _stash_sign_in_sessions;
INSERT INTO audit_events SELECT * FROM _stash_audit_events;
INSERT INTO player_profiles SELECT * FROM _stash_player_profiles;
INSERT INTO guardian_contacts SELECT * FROM _stash_guardian_contacts;
INSERT INTO player_account_contacts SELECT * FROM _stash_player_account_contacts;
INSERT INTO parent_links SELECT * FROM _stash_parent_links;
INSERT INTO player_stages SELECT * FROM _stash_player_stages;
INSERT INTO player_stage_history SELECT * FROM _stash_player_stage_history;
INSERT INTO player_markets SELECT * FROM _stash_player_markets;
INSERT INTO club_feedback SELECT * FROM _stash_club_feedback;
INSERT INTO player_extra_clips SELECT * FROM _stash_player_extra_clips;
INSERT INTO opportunity_requests SELECT * FROM _stash_opportunity_requests;
INSERT INTO opportunity_responses SELECT * FROM _stash_opportunity_responses;
INSERT INTO opportunity_request_pauses SELECT * FROM _stash_opportunity_request_pauses;
INSERT INTO opportunity_alerts SELECT * FROM _stash_opportunity_alerts;
INSERT INTO message_threads SELECT * FROM _stash_message_threads;
INSERT INTO messages SELECT * FROM _stash_messages;
INSERT INTO announcement_recipients SELECT * FROM _stash_announcement_recipients;
INSERT INTO privacy_consents SELECT * FROM _stash_privacy_consents;
INSERT INTO deletion_requests SELECT * FROM _stash_deletion_requests;
INSERT INTO deletion_request_events SELECT * FROM _stash_deletion_request_events;
INSERT INTO partners SELECT * FROM _stash_partners;
INSERT INTO player_partners SELECT * FROM _stash_player_partners;
INSERT INTO player_views SELECT * FROM _stash_player_views;
INSERT INTO welcome_pack_versions SELECT * FROM _stash_welcome_pack_versions;
INSERT INTO welcome_pack_sends SELECT * FROM _stash_welcome_pack_sends;
INSERT INTO checkins SELECT * FROM _stash_checkins;
INSERT INTO checkin_answers SELECT * FROM _stash_checkin_answers;
INSERT INTO checkin_events SELECT * FROM _stash_checkin_events;
INSERT INTO checkin_holds SELECT * FROM _stash_checkin_holds;
INSERT INTO checkin_final_notices SELECT * FROM _stash_checkin_final_notices;
DROP TABLE _stash_session;
DROP TABLE _stash_invitations;
DROP TABLE _stash_auth_tokens;
DROP TABLE _stash_credential;
DROP TABLE _stash_legacy_credentials;
DROP TABLE _stash_user_hub_access;
DROP TABLE _stash_sign_in_sessions;
DROP TABLE _stash_audit_events;
DROP TABLE _stash_player_profiles;
DROP TABLE _stash_guardian_contacts;
DROP TABLE _stash_player_account_contacts;
DROP TABLE _stash_parent_links;
DROP TABLE _stash_player_stages;
DROP TABLE _stash_player_stage_history;
DROP TABLE _stash_player_markets;
DROP TABLE _stash_club_feedback;
DROP TABLE _stash_player_extra_clips;
DROP TABLE _stash_opportunity_requests;
DROP TABLE _stash_opportunity_responses;
DROP TABLE _stash_opportunity_request_pauses;
DROP TABLE _stash_opportunity_alerts;
DROP TABLE _stash_message_threads;
DROP TABLE _stash_messages;
DROP TABLE _stash_announcement_recipients;
DROP TABLE _stash_privacy_consents;
DROP TABLE _stash_deletion_requests;
DROP TABLE _stash_deletion_request_events;
DROP TABLE _stash_partners;
DROP TABLE _stash_player_partners;
DROP TABLE _stash_player_views;
DROP TABLE _stash_welcome_pack_versions;
DROP TABLE _stash_welcome_pack_sends;
DROP TABLE _stash_checkins;
DROP TABLE _stash_checkin_answers;
DROP TABLE _stash_checkin_events;
DROP TABLE _stash_checkin_holds;
DROP TABLE _stash_checkin_final_notices;
