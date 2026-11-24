-- Issue #225 (Portal Pack p.3, ch.5 §6): the Acceptance Letter's own number, FXP-ACC-YYYY-NNNN, and the stored letter PDF. payment_plans is at D1's column limit, so both are
-- side tables. The payment reference FXP-<code> (payment_plans.reference) is unchanged: it stays the transfer reference in section 7.1.
-- One number per plan, assigned on the first letter snapshot in one statement (the next seq of the issue year) and never changed: a retry, a copy or a resend reads the same row.
-- YYYY is the issue year in the business time zone; NNNN restarts at 0001 each year and never repeats within a year (the UNIQUE pair). No foreign key and never deleted: a
-- number stays used even when its plan is removed (the staging seed), so the next one is always new.
CREATE TABLE letter_refs (
  submission_id TEXT PRIMARY KEY,
  year INTEGER NOT NULL CHECK (year BETWEEN 2000 AND 9999),
  seq INTEGER NOT NULL CHECK (seq >= 1),
  created_at TEXT NOT NULL,
  UNIQUE (year, seq)
);
-- The letter PDF as first made, in the portal's private bucket (PORTAL_FILES) under letters/<submission>/<letter number>.pdf (the welcome-pdf Worker writes welcome/ only).
-- values_hash is the SHA-256 of the values it was drawn from: a copy or resend with the same values attaches these bytes; while the player letter is unsent a changed snapshot
-- (an extension) draws and replaces it. Staff open it from /approvals/[id], the player from /player/agreement.
CREATE TABLE letter_files (
  submission_id TEXT PRIMARY KEY,
  object_key TEXT NOT NULL,
  values_hash TEXT NOT NULL,
  stored_at TEXT NOT NULL
);
