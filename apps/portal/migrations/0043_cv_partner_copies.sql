-- Plan 0113: partner CV without contact information. R2 holds the copies (cv-redacted/...); D1 holds who prepared, reviewed, confirmed and rejected them. Rows are never deleted.
-- A copy an admin prepared (Prepare partner copy). One row per admin and stem; identical bytes from two admins or stems share one object.
CREATE TABLE cv_partner_prepared (
  partner_key TEXT NOT NULL,
  stem TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  prepared_by TEXT NOT NULL,
  prepared_at TEXT NOT NULL,
  fetched_at TEXT,
  reviewed_at TEXT,
  PRIMARY KEY (partner_key, stem, prepared_by)
);
-- The pointer: the confirmed partner copy partners see for this contact and approval version. A new UUID per Confirm.
CREATE TABLE cv_partner_copies (
  contact_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  confirmation_id TEXT NOT NULL,
  stem TEXT NOT NULL,
  partner_key TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  confirmed_by TEXT NOT NULL,
  confirmed_at TEXT NOT NULL,
  PRIMARY KEY (contact_id, version)
);
-- Not clean: a rejected stem stays rejected, and a rejected copy's bytes can never be confirmed again for that contact.
CREATE TABLE cv_partner_rejections (
  stem TEXT PRIMARY KEY,
  rejected_by TEXT NOT NULL,
  rejected_at TEXT NOT NULL
);
CREATE TABLE cv_partner_rejected_copies (
  contact_id TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  PRIMARY KEY (contact_id, sha256)
);
