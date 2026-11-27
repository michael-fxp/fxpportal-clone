-- Issue #307 (plan 0114): the Welcome Pack. Additive: two new tables, no existing table changes and no column is added to payment_plans.

-- Each uploaded version of the one Welcome Pack PDF. The current version is the newest row. The file is in PORTAL_FILES (private R2) at r2_key
-- (welcome-pack/<id>.pdf, never under welcome/, so the public /welcome/ route cannot serve it). Old versions and their files stay.
CREATE TABLE welcome_pack_versions (
  id TEXT PRIMARY KEY,
  r2_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  version_label TEXT NOT NULL CHECK (length(version_label) BETWEEN 1 AND 40),
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  sha256 TEXT NOT NULL,
  uploaded_by TEXT REFERENCES account(id),
  uploaded_at TEXT NOT NULL
);
CREATE INDEX welcome_pack_versions_uploaded ON welcome_pack_versions(uploaded_at DESC);

-- Each Welcome Pack a player or a parent was sent (attached), or should have been sent but went without one (missing).
-- kind: welcome (the You're in email at Funds received), parent_invite (a parent linked after Funds received), resend (an admin's Resend).
CREATE TABLE welcome_pack_sends (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES onboarding_submissions(id),
  recipient TEXT NOT NULL CHECK (recipient IN ('player', 'parent')),
  kind TEXT NOT NULL CHECK (kind IN ('welcome', 'parent_invite', 'resend')),
  status TEXT NOT NULL CHECK (status IN ('attached', 'missing')),
  version_id TEXT REFERENCES welcome_pack_versions(id),
  actor_user_id TEXT,
  sent_at TEXT NOT NULL
);
-- At most one automatic pack per recipient per registration: a retried step never sends a second pack. Resends are not limited.
CREATE UNIQUE INDEX welcome_pack_sends_once ON welcome_pack_sends(submission_id, recipient) WHERE kind <> 'resend';
CREATE INDEX welcome_pack_sends_submission ON welcome_pack_sends(submission_id, sent_at);
