-- Plan 0106: player email verification at sign-up. A 6-digit code is emailed to the player email on the Onboard Player form; only an HMAC of the code and a SHA-256 of the
-- one-time token given after verify are stored. Additive only.
CREATE TABLE email_verifications (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  purpose TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  verified_at TEXT,
  token_hash TEXT,
  used_at TEXT,
  used_by_submission_id TEXT
);
CREATE INDEX idx_email_verifications_email ON email_verifications(email, created_at DESC);
CREATE UNIQUE INDEX idx_email_verifications_token ON email_verifications(token_hash) WHERE token_hash IS NOT NULL;
ALTER TABLE onboarding_submissions ADD COLUMN player_email_verified_at TEXT;
