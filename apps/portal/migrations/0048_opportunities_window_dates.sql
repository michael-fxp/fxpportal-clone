-- Issue #179: the unpaid player's journey. Two admin tables: the Opportunities log (recent opportunities shown to unpaid players) and Window Dates (the transfer window countdown).
-- The Opportunities log. No club name and no salary are stored, so neither can reach a player. Rows are archived (archived_at), never deleted.
CREATE TABLE opportunities (
  id TEXT PRIMARY KEY,
  country TEXT NOT NULL CHECK (length(country) = 2),
  level_tier TEXT NOT NULL CHECK (level_tier IN ('Amateur', 'Low semi pro', 'Semi pro', 'Low pro', 'Mid pro', 'College or academy')),
  position TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('trial', 'signing')),
  opportunity_on TEXT NOT NULL,
  passport TEXT NOT NULL CHECK (passport IN ('eu', 'non_eu', 'any')),
  archived_at TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT,
  updated_at TEXT NOT NULL,
  updated_by TEXT
);
CREATE INDEX opportunities_recent ON opportunities(opportunity_on) WHERE archived_at IS NULL;
-- Window Dates. country is ISO alpha-2, or ALL for "All other leagues". closes_on is optional (the Default Summer row has none).
CREATE TABLE window_dates (
  id TEXT PRIMARY KEY,
  country TEXT NOT NULL CHECK (country = 'ALL' OR length(country) = 2),
  window_name TEXT NOT NULL CHECK (window_name IN ('Winter', 'Spring', 'Summer')),
  opens_on TEXT NOT NULL,
  closes_on TEXT,
  status TEXT NOT NULL CHECK (status IN ('confirmed', 'estimate', 'default')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT
);
CREATE INDEX window_dates_country ON window_dates(country, opens_on);
-- The "All other leagues" Default Summer row. Its opening date is a placeholder to confirm (LORE supplies the 2027 table for a follow-up seed).
INSERT INTO window_dates(id, country, window_name, opens_on, closes_on, status, created_at, updated_at, updated_by)
  VALUES ('default-summer-all', 'ALL', 'Summer', '2027-07-01', NULL, 'default', '2026-11-23T00:00:00.000Z', '2026-11-23T00:00:00.000Z', NULL);
