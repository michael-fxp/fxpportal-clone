-- Better Auth owns sign-in and sessions (plan 0081). Its `user` model maps to the existing `account` table, its `account` model to this new `credential` table.
-- legacy_credentials has the same shape but is not reused: its old hashes could revive old passwords. Additive only: nothing is cleared or dropped, and account.password_hash stays frozen for rollback.
-- Backfill: one row per account with a hash and no reset pending. A NULL hash or password_reset_required=1 gets no row, so that account cannot sign in until it sets a password. Invited staff on the default password do get one.
-- `backfill:` ids and updatedAt = createdAt mark rows nothing has touched since this migration; scripts/auth-cutover.ts relies on both (setPassword gives new rows random ids and always bumps updatedAt).
-- Any later rebuild of `account` must stash `credential` too, as 0018 does for the other child tables: ON DELETE CASCADE would otherwise empty it.
CREATE TABLE credential (
  id TEXT PRIMARY KEY,
  accountId TEXT NOT NULL,
  providerId TEXT NOT NULL,
  userId TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  accessToken TEXT,
  refreshToken TEXT,
  idToken TEXT,
  accessTokenExpiresAt TEXT,
  refreshTokenExpiresAt TEXT,
  scope TEXT,
  password TEXT,
  createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (userId, providerId)
);
CREATE INDEX idx_credential_user ON credential(userId);
INSERT INTO credential (id,accountId,providerId,userId,password)
  SELECT 'backfill:' || id, id, 'credential', id, password_hash FROM account WHERE password_hash IS NOT NULL AND password_reset_required=0;
