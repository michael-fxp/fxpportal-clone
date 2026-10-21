-- Login history survives sign-out, session expiry and password resets.
CREATE TABLE sign_in_sessions (
  id TEXT PRIMARY KEY,
  account_id TEXT REFERENCES account(id) ON DELETE SET NULL,
  location TEXT NOT NULL,
  device TEXT NOT NULL,
  ip_address TEXT NOT NULL,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('success','failure'))
);
CREATE INDEX idx_sign_in_sessions_account_time ON sign_in_sessions(account_id, created_at DESC, id DESC);
CREATE INDEX idx_sign_in_sessions_time ON sign_in_sessions(created_at);
