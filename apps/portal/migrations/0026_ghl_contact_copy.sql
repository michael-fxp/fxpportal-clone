-- Every GHL contact field in D1 (plan 0084). Additive: new columns with defaults and one new table.
-- contact_json is the player's contact as GHL returns it, with customFields replaced by custom: { "<field key>": value } (an id not in ghl_fields stays under its id).
-- '{}' or a NULL contact_copied_at means no copy yet: Player Detail and Home then read GHL live (decision 5). List queries never select contact_json.
ALTER TABLE player_contacts ADD COLUMN contact_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE player_contacts ADD COLUMN contact_copied_at TEXT;
-- The location's contact custom fields, upserted by every import, import by email, sync and Refresh; rows GHL no longer returns are deleted.
CREATE TABLE ghl_fields (
  id TEXT PRIMARY KEY,
  field_key TEXT NOT NULL,
  name TEXT NOT NULL,
  data_type TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
-- Players whose copy a sync run wrote (decision 7): existing ones and the ones the run added.
ALTER TABLE ghl_sync_runs ADD COLUMN refreshed INTEGER NOT NULL DEFAULT 0;
