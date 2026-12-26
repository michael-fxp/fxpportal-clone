-- Issue #791: the Privacy Policy tick on the set-password screen. Additive only: one new table beside `privacy_consents`, whose rows and CHECK on `kind` stay as they are.
-- One row per player the tick is for, written in the same batch that uses the invite link. A reader of consents reads both tables.
-- kind has no list of values here, so a later source needs no rebuild (lib/privacy.ts holds the names). No foreign keys, so a later rebuild of `account` cannot drop a consent.
-- account_id: the player. actor_account_id: whose set-password screen it was (the player's own, or the parent's). respondent: who the tick says agreed.
CREATE TABLE account_consents (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind <> ''),
  version TEXT NOT NULL CHECK (length(version) BETWEEN 1 AND 100),
  accepted_at TEXT NOT NULL,
  actor_account_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  respondent TEXT NOT NULL CHECK (respondent IN ('player', 'guardian'))
);
CREATE INDEX idx_account_consents_account ON account_consents(account_id);
