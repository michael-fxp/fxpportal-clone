-- Issue #795 (epic #787): personal referral links. Additive only: two new tables, no existing table or row changes. No foreign keys, so a later rebuild of `account` cannot drop money records.
-- One code per player account, for good: a link shared once keeps working after a status change.
CREATE TABLE referral_codes (
  account_id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE CHECK (length(code) = 10),
  created_at TEXT NOT NULL
);
-- One row per form submission with a code (id: GHL's submission ID), also of friends who never join. Written once; who is credited never changes. rejected_reason NULL: attributed.
-- applied_at is when the friend submitted the form (GHL's time), not when the portal heard of it.
-- referrer_account_id is NULL only for a code no player has. email is lower case and phone is digits only, country code first; both NULL once the friend is anonymised.
CREATE TABLE referral_applications (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  referrer_account_id TEXT,
  ghl_contact_id TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  applied_at TEXT NOT NULL,
  rejected_reason TEXT CHECK (rejected_reason IS NULL OR rejected_reason IN ('unknown_code', 'own_link', 'earlier_link', 'existing_player', 'existing_lead', 'referrer_not_eligible')),
  CHECK (referrer_account_id IS NOT NULL OR rejected_reason IS 'unknown_code')
);
-- "The first link wins", held by the database: two notices at the same time cannot both be attributed.
CREATE UNIQUE INDEX idx_referral_attributed_contact ON referral_applications(ghl_contact_id) WHERE rejected_reason IS NULL;
CREATE UNIQUE INDEX idx_referral_attributed_email ON referral_applications(email) WHERE rejected_reason IS NULL AND email IS NOT NULL;
CREATE UNIQUE INDEX idx_referral_attributed_phone ON referral_applications(phone) WHERE rejected_reason IS NULL AND phone IS NOT NULL;
CREATE INDEX idx_referral_referrer ON referral_applications(referrer_account_id, applied_at);
CREATE INDEX idx_referral_contact ON referral_applications(ghl_contact_id);
CREATE INDEX idx_referral_email ON referral_applications(email);
CREATE INDEX idx_referral_phone ON referral_applications(phone);
