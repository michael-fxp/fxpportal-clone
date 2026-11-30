-- Issue #268 (plan 0116), slice C: opportunities a placement partner sends from /partner/opportunities. Admins and Recruitment staff (opportunities.manage) publish one,
-- which makes a normal Opportunities log row (opportunity_id), or decline it with a reason the partner sees. Additive only.
-- A submission keeps the club's name (team) and the offer, which an opportunities row never holds (migration 0048), so they stay here and never reach a player.
-- country is ISO 3166-1 alpha-2 in upper case. positions_json is a JSON array of 1 to 4 position codes. submitted_by and decided_by are account ids with no foreign key
-- (as partners.created_by), so a later account rebuild needs no stash of this table.
CREATE TABLE partner_opportunities (
  id TEXT PRIMARY KEY,
  partner_id TEXT NOT NULL REFERENCES partners(id),
  submitted_by TEXT NOT NULL,
  country TEXT NOT NULL CHECK (length(country) = 2 AND country = upper(country)),
  team TEXT NOT NULL CHECK (length(team) BETWEEN 1 AND 80),
  positions_json TEXT NOT NULL CHECK (json_valid(positions_json) AND json_array_length(positions_json) BETWEEN 1 AND 4),
  passport TEXT NOT NULL CHECK (passport IN ('eu', 'non_eu', 'any')),
  kind TEXT NOT NULL CHECK (kind IN ('trial', 'signing')),
  level_tier TEXT NOT NULL CHECK (level_tier IN ('Amateur', 'Low semi pro', 'Semi pro', 'Low pro', 'Mid pro', 'College or academy')),
  offer TEXT CHECK (offer IS NULL OR length(offer) <= 200),
  notes TEXT CHECK (notes IS NULL OR length(notes) <= 1000),
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'published', 'declined')),
  decline_reason TEXT CHECK (decline_reason IS NULL OR length(decline_reason) <= 500),
  opportunity_id TEXT REFERENCES opportunities(id),
  decided_by TEXT,
  decided_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_partner_opportunities_partner ON partner_opportunities(partner_id, created_at);
CREATE INDEX idx_partner_opportunities_status ON partner_opportunities(status, created_at);
