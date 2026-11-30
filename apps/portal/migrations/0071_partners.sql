-- Issue #140: partners and the players each partner is assigned to, in D1 (owner decision 25 Nov 2026). The portal never writes partners to GHL; the existing
-- GHL "Partner Access" values are imported once, read only (server/partners.ts `importPartners`). Additive only.
-- partners: the admin-managed list (add, rename, archive; never deleted). name is unique ignoring case (A-Z), at most 80 characters. archived_at set: hidden from
-- new assignments, kept on the players that have it. account_id: NULL until issue #268 (partner logins) links a partner to a portal account.
CREATE TABLE partners (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(trim(name)) BETWEEN 1 AND 80),
  account_id TEXT UNIQUE REFERENCES account(id),
  archived_at TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
-- player_partners: one row per player (GHL contact id, as player_contacts) and partner. Who assigned it and when; every change also writes an audit_events row.
CREATE TABLE player_partners (
  contact_id TEXT NOT NULL,
  partner_id TEXT NOT NULL REFERENCES partners(id),
  assigned_by TEXT NOT NULL,
  assigned_at TEXT NOT NULL,
  PRIMARY KEY (contact_id, partner_id)
);
CREATE INDEX idx_player_partners_partner ON player_partners(partner_id);
-- partner_import: one row once the GHL import ran (id is always 1), so it runs once.
CREATE TABLE partner_import (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  imported_at TEXT NOT NULL,
  imported_by TEXT NOT NULL,
  partners_added INTEGER NOT NULL,
  links_added INTEGER NOT NULL
);
