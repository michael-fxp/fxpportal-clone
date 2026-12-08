-- Issue #478: /launch, existing players activate with a 6-digit email code. Additive only.
-- One row per code sent. Only HMAC-SHA-256 hashes of the code and of the 15-minute handoff token are stored, never the values. Times are unix seconds.
-- attempts counts the guesses claimed against the code (at most max_attempts); locked_at is set by the last wrong guess; verified_at by the right one, which also stores the
-- handoff token's hash. handoff_claim is the one-time marker of the Set password batch (the same pattern as auth_tokens.claim). revoked_at: replaced by a newer code or by a completed launch.
-- account_id has no foreign key on purpose: migrations that rebuild the account table (0039, 0079) would otherwise have to stash this table too.
-- The launch switch is the portal_settings key `launch_enabled` ('on'; off when missing). Rate limits use auth_rate_limits with hashed buckets (launch:email:<hash>, launch:ip:<hash>).
CREATE TABLE launch_verification_codes (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  expires_at INTEGER NOT NULL,
  locked_at INTEGER,
  verified_at INTEGER,
  handoff_token_hash TEXT UNIQUE,
  handoff_expires_at INTEGER,
  handoff_used_at INTEGER,
  handoff_claim TEXT,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_launch_codes_account ON launch_verification_codes(account_id, created_at DESC);
CREATE INDEX idx_launch_codes_completed ON launch_verification_codes(handoff_used_at) WHERE handoff_used_at IS NOT NULL;
