-- Preserve legacy credential hashes for rollback/reset; identities keep their IDs.
ALTER TABLE account RENAME TO legacy_credentials;
ALTER TABLE user RENAME TO account;
ALTER TABLE account ADD COLUMN password_hash TEXT;
ALTER TABLE account ADD COLUMN password_reset_required INTEGER NOT NULL DEFAULT 1;
UPDATE account SET password_hash=(SELECT password FROM legacy_credentials c WHERE c.userId=account.id AND c.providerId='credential' AND c.password LIKE 'pbkdf2-sha256$%' LIMIT 1);
UPDATE account SET password_reset_required=0 WHERE password_hash IS NOT NULL;
-- Old plaintext-token sessions are not accepted by the replacement implementation.
DELETE FROM session;
CREATE TABLE auth_tokens (
 token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('reset','invite')), expires_at INTEGER NOT NULL,
 claim TEXT, created_at INTEGER NOT NULL
);
CREATE INDEX idx_auth_tokens_account ON auth_tokens(account_id);
CREATE TABLE auth_rate_limits (bucket TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires_at INTEGER NOT NULL);
