-- Plan 0109 (issue #152): player login with the Acceptance Letter, and the parent's own login.
-- 1. `account` gets the role `parent`. SQLite cannot alter a CHECK constraint, so the table is rebuilt as 0018 did: every child table that references account(id) is stashed and
--    emptied (a DROP of the parent would cascade into them), the table is rebuilt with every column added since 0018 (lastActiveAt 0024, is_funds_reviewer 0033), and the children
--    are restored. Children: session, invitations, auth_tokens, player_profiles (and guardian_contacts through it), audit_events, legacy_credentials, sign_in_sessions,
--    user_hub_access, credential (0023) and player_account_contacts (0027). Their own tables and indexes are not dropped, so their indexes stay. Existing rows copy unchanged.
-- 2. `parent_links`: which player accounts a parent account may follow (read only, /parent).
-- 3. `payment_plans` remembers the parent account and the parent's current set-password link (a secret, as invite_link: never logged, never in an admin payload).
-- No backfill: registrations already past setup get no parent invite automatically; staff can send it from the approvals page.
PRAGMA defer_foreign_keys=on;
CREATE TABLE _stash_session AS SELECT * FROM session;
CREATE TABLE _stash_invitations AS SELECT * FROM invitations;
CREATE TABLE _stash_auth_tokens AS SELECT * FROM auth_tokens;
CREATE TABLE _stash_player_profiles AS SELECT * FROM player_profiles;
CREATE TABLE _stash_guardian_contacts AS SELECT * FROM guardian_contacts;
CREATE TABLE _stash_audit_events AS SELECT * FROM audit_events;
CREATE TABLE _stash_legacy_credentials AS SELECT * FROM legacy_credentials;
CREATE TABLE _stash_sign_in_sessions AS SELECT * FROM sign_in_sessions;
CREATE TABLE _stash_user_hub_access AS SELECT * FROM user_hub_access;
CREATE TABLE _stash_credential AS SELECT * FROM credential;
CREATE TABLE _stash_player_account_contacts AS SELECT * FROM player_account_contacts;
DELETE FROM guardian_contacts;
DELETE FROM player_profiles;
DELETE FROM session;
DELETE FROM invitations;
DELETE FROM auth_tokens;
DELETE FROM audit_events;
DELETE FROM legacy_credentials;
DELETE FROM sign_in_sessions;
DELETE FROM user_hub_access;
DELETE FROM credential;
DELETE FROM player_account_contacts;
CREATE TABLE account_new (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  emailVerified INTEGER NOT NULL DEFAULT 0,
  image TEXT,
  role TEXT NOT NULL DEFAULT 'staff' CHECK(role IN ('admin','staff','closer','player','parent')),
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
  is_funds_reviewer INTEGER NOT NULL DEFAULT 0
);
INSERT INTO account_new (id,name,email,emailVerified,image,role,status,banned,banReason,banExpires,createdAt,updatedAt,password_hash,password_reset_required,must_change_password,is_player_approver,lastActiveAt,is_funds_reviewer)
  SELECT id,name,email,emailVerified,image,role,status,banned,banReason,banExpires,createdAt,updatedAt,password_hash,password_reset_required,must_change_password,is_player_approver,lastActiveAt,is_funds_reviewer FROM account;
DROP TABLE account;
ALTER TABLE account_new RENAME TO account;
INSERT INTO session SELECT * FROM _stash_session;
INSERT INTO invitations SELECT * FROM _stash_invitations;
INSERT INTO auth_tokens SELECT * FROM _stash_auth_tokens;
INSERT INTO player_profiles SELECT * FROM _stash_player_profiles;
INSERT INTO guardian_contacts SELECT * FROM _stash_guardian_contacts;
INSERT INTO audit_events SELECT * FROM _stash_audit_events;
INSERT INTO legacy_credentials SELECT * FROM _stash_legacy_credentials;
INSERT INTO sign_in_sessions SELECT * FROM _stash_sign_in_sessions;
INSERT INTO user_hub_access SELECT * FROM _stash_user_hub_access;
INSERT INTO credential SELECT * FROM _stash_credential;
INSERT INTO player_account_contacts SELECT * FROM _stash_player_account_contacts;
DROP TABLE _stash_session;
DROP TABLE _stash_invitations;
DROP TABLE _stash_auth_tokens;
DROP TABLE _stash_player_profiles;
DROP TABLE _stash_guardian_contacts;
DROP TABLE _stash_audit_events;
DROP TABLE _stash_legacy_credentials;
DROP TABLE _stash_sign_in_sessions;
DROP TABLE _stash_user_hub_access;
DROP TABLE _stash_credential;
DROP TABLE _stash_player_account_contacts;
CREATE TABLE parent_links (
  parent_account_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  player_account_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (parent_account_id, player_account_id)
);
CREATE INDEX idx_parent_links_player ON parent_links(player_account_id);
ALTER TABLE payment_plans ADD COLUMN parent_account_id TEXT;
ALTER TABLE payment_plans ADD COLUMN parent_invite_link TEXT;
ALTER TABLE payment_plans ADD COLUMN parent_invite_id TEXT;
ALTER TABLE payment_plans ADD COLUMN parent_invite_sent_at TEXT;
