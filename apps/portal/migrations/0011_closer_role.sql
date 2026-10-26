-- Closer role (plan 0026): a third role for people who enter new players and nothing else. Closers have no hubs.
-- SQLite cannot alter a CHECK constraint, so `account` is rebuilt as 0003 did. Dropping it would cascade into, or null, every table that points at it,
-- so each of those tables is stashed: its rows are deleted before the drop and restored after the rename. Their tables and indexes stay as they are.
-- user_hub_access is dropped and recreated with the same definition. must_change_password and is_player_approver keep their defaults and CHECK.
-- Existing roles are already admin or staff, so they copy unchanged. Migrations 0001-0010 are not edited.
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
DELETE FROM guardian_contacts;
DELETE FROM player_profiles;
DELETE FROM session;
DELETE FROM invitations;
DELETE FROM auth_tokens;
DELETE FROM audit_events;
DELETE FROM legacy_credentials;
DELETE FROM sign_in_sessions;
DROP TABLE user_hub_access;
CREATE TABLE account_new (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  emailVerified INTEGER NOT NULL DEFAULT 0,
  image TEXT,
  role TEXT NOT NULL DEFAULT 'staff' CHECK(role IN ('admin','staff','closer')),
  status TEXT NOT NULL DEFAULT 'invited' CHECK(status IN ('invited','active','disabled')),
  banned INTEGER DEFAULT 0,
  banReason TEXT,
  banExpires TEXT,
  createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  password_hash TEXT,
  password_reset_required INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  is_player_approver INTEGER NOT NULL DEFAULT 0 CHECK (is_player_approver IN (0,1))
);
INSERT INTO account_new (id,name,email,emailVerified,image,role,status,banned,banReason,banExpires,createdAt,updatedAt,password_hash,password_reset_required,must_change_password,is_player_approver)
  SELECT id,name,email,emailVerified,image,role,status,banned,banReason,banExpires,createdAt,updatedAt,password_hash,password_reset_required,must_change_password,is_player_approver FROM account;
DROP TABLE account;
ALTER TABLE account_new RENAME TO account;
CREATE TABLE user_hub_access (
  user_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  hub TEXT NOT NULL,
  PRIMARY KEY (user_id, hub)
);
INSERT INTO session SELECT * FROM _stash_session;
INSERT INTO invitations SELECT * FROM _stash_invitations;
INSERT INTO auth_tokens SELECT * FROM _stash_auth_tokens;
INSERT INTO player_profiles SELECT * FROM _stash_player_profiles;
INSERT INTO guardian_contacts SELECT * FROM _stash_guardian_contacts;
INSERT INTO audit_events SELECT * FROM _stash_audit_events;
INSERT INTO legacy_credentials SELECT * FROM _stash_legacy_credentials;
INSERT INTO sign_in_sessions SELECT * FROM _stash_sign_in_sessions;
INSERT INTO user_hub_access SELECT * FROM _stash_user_hub_access;
DROP TABLE _stash_session;
DROP TABLE _stash_invitations;
DROP TABLE _stash_auth_tokens;
DROP TABLE _stash_player_profiles;
DROP TABLE _stash_guardian_contacts;
DROP TABLE _stash_audit_events;
DROP TABLE _stash_legacy_credentials;
DROP TABLE _stash_sign_in_sessions;
DROP TABLE _stash_user_hub_access;
CREATE INDEX IF NOT EXISTS idx_session_user ON session(userId);
CREATE INDEX IF NOT EXISTS idx_invitation_user ON invitations(user_id);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_account ON auth_tokens(account_id);
CREATE INDEX IF NOT EXISTS idx_audit_affected_created ON audit_events(affected_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_account_user ON legacy_credentials(userId);
CREATE INDEX IF NOT EXISTS idx_sign_in_sessions_account_time ON sign_in_sessions(account_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_sign_in_sessions_time ON sign_in_sessions(created_at);
