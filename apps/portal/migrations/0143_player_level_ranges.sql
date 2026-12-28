-- Issue #844: a player's level as a range ("Entry Semi Pro to Semi Pro"), set by an admin. Add-only.
-- The upper end stays where the level is today (GHL Application Playing Level and its copy in player_contacts.list_json.level); this row adds the lower end the admin chose.
-- The range counts only while level_to is still the player's level in use (decision 8), so a level changed in GHL later never leaves a range nobody chose. One row per contact.
-- level_from at or below level_to is checked by the server. updated_by is the admin's account id. No foreign keys, as player_contacts rows are rewritten by the sync.
CREATE TABLE player_level_ranges (
  contact_id TEXT PRIMARY KEY,
  level_from TEXT NOT NULL,
  level_to TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
