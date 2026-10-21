-- Two roles (admin, staff) and per-user hub access.
-- SQLite cannot alter a CHECK constraint, so `account` is rebuilt. Dropping it would cascade-delete
-- sessions, invitations, auth tokens and profiles, so their rows are stashed and restored.
PRAGMA defer_foreign_keys=on;
CREATE TABLE _stash_session AS SELECT * FROM session;
CREATE TABLE _stash_invitations AS SELECT * FROM invitations;
CREATE TABLE _stash_auth_tokens AS SELECT * FROM auth_tokens;
CREATE TABLE _stash_player_profiles AS SELECT * FROM player_profiles;
CREATE TABLE _stash_guardian_contacts AS SELECT * FROM guardian_contacts;
CREATE TABLE _stash_audit_events AS SELECT * FROM audit_events;
CREATE TABLE _stash_legacy_credentials AS SELECT * FROM legacy_credentials;
DELETE FROM guardian_contacts;
DELETE FROM player_profiles;
DELETE FROM session;
DELETE FROM invitations;
DELETE FROM auth_tokens;
DELETE FROM audit_events;
DELETE FROM legacy_credentials;
CREATE TABLE account_new (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  emailVerified INTEGER NOT NULL DEFAULT 0,
  image TEXT,
  role TEXT NOT NULL DEFAULT 'staff' CHECK(role IN ('admin','staff')),
  status TEXT NOT NULL DEFAULT 'invited' CHECK(status IN ('invited','active','disabled')),
  banned INTEGER DEFAULT 0,
  banReason TEXT,
  banExpires TEXT,
  createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  password_hash TEXT,
  password_reset_required INTEGER NOT NULL DEFAULT 1
);
INSERT INTO account_new (id,name,email,emailVerified,image,role,status,banned,banReason,banExpires,createdAt,updatedAt,password_hash,password_reset_required)
  SELECT id,name,email,emailVerified,image,CASE WHEN role='admin' THEN 'admin' ELSE 'staff' END,status,banned,banReason,banExpires,createdAt,updatedAt,password_hash,password_reset_required FROM account;
DROP TABLE account;
ALTER TABLE account_new RENAME TO account;
INSERT INTO session SELECT * FROM _stash_session;
INSERT INTO invitations SELECT * FROM _stash_invitations;
INSERT INTO auth_tokens SELECT * FROM _stash_auth_tokens;
INSERT INTO player_profiles SELECT * FROM _stash_player_profiles;
INSERT INTO guardian_contacts SELECT * FROM _stash_guardian_contacts;
INSERT INTO audit_events SELECT * FROM _stash_audit_events;
INSERT INTO legacy_credentials SELECT * FROM _stash_legacy_credentials;
DROP TABLE _stash_session;
DROP TABLE _stash_invitations;
DROP TABLE _stash_auth_tokens;
DROP TABLE _stash_player_profiles;
DROP TABLE _stash_guardian_contacts;
DROP TABLE _stash_audit_events;
DROP TABLE _stash_legacy_credentials;
CREATE INDEX IF NOT EXISTS idx_session_user ON session(userId);
CREATE INDEX IF NOT EXISTS idx_invitation_user ON invitations(user_id);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_account ON auth_tokens(account_id);
CREATE INDEX IF NOT EXISTS idx_audit_affected_created ON audit_events(affected_user_id, created_at DESC);
CREATE TABLE user_hub_access (
  user_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  hub TEXT NOT NULL,
  PRIMARY KEY (user_id, hub)
);
-- Every existing staff account keeps access to every hub. Admins have all hubs implicitly.
INSERT INTO user_hub_access (user_id, hub) SELECT id, 'closers' FROM account WHERE role='staff';
INSERT INTO user_hub_access (user_id, hub) SELECT id, 'creatives' FROM account WHERE role='staff';
INSERT INTO user_hub_access (user_id, hub) SELECT id, 'player_management' FROM account WHERE role='staff';
INSERT INTO user_hub_access (user_id, hub) SELECT id, 'recruitment' FROM account WHERE role='staff';
INSERT INTO user_hub_access (user_id, hub) SELECT id, 'highlight_editors' FROM account WHERE role='staff';
INSERT INTO user_hub_access (user_id, hub) SELECT id, 'affiliates' FROM account WHERE role='staff';
INSERT INTO user_hub_access (user_id, hub) SELECT id, 'administration' FROM account WHERE role='staff';
