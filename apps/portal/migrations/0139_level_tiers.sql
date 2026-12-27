-- Issue #815 (epic #813): the level tiers are Amateur, High Amateur, Entry Semi Pro, Semi Pro, High Semi Pro, Entry Pro, Mid-Level Pro. This renames every stored level:
--   Low semi pro -> Entry Semi Pro, Semi pro -> Semi Pro, Low pro -> Entry Pro, Mid pro -> Mid-Level Pro. College or academy stays (no longer offered). High Amateur and High Semi Pro are new: no stored row becomes one.
-- Owner only: read the counts first (`pnpm --filter @fxp/portal levels:count --env staging`), then apply. Take a D1 Time Travel bookmark before production.
-- 1. opportunities, partner_opportunities and results hold the names in a CHECK, which SQLite cannot alter, so they are rebuilt: every row and column is copied, in rowid order,
--    and the indexes come back under their old names. The CHECK lists keep the old names too: the old Worker still runs for some minutes after this migration, and its writes must
--    not fail. The new Worker writes no old name and reads one as its new tier. opportunity_requests, opportunity_alerts and partner_opportunities point at opportunities, and opportunity_responses
--    cascades from opportunity_requests, so they are set aside and emptied (children first) while it is swapped, then restored, as 0079 did for account.
--    tests/level-tiers-migration.test.ts re-reads the foreign keys and fails if a table is missing here.
-- 2. Text columns and stored JSON are updated in place: payment_plans.playing_level, plan_pathway, player_markets, player_contacts.list_json, player_views.query, the market events
--    in plan_events, and the letter snapshots not sent yet (those are written again on sending).
-- Left alone: letters already sent (letter_snapshot_json, letter_files), player_contacts.contact_json (the raw GHL copy), payment_plans.target_level (a country), and sentences
-- in notices and in opportunity requirements.
PRAGMA defer_foreign_keys=on;
CREATE TABLE _level_names (old_name TEXT PRIMARY KEY, new_name TEXT NOT NULL);
INSERT INTO _level_names (old_name, new_name) VALUES ('low semi pro', 'Entry Semi Pro'), ('semi pro', 'Semi Pro'), ('low pro', 'Entry Pro'), ('mid pro', 'Mid-Level Pro');

CREATE TABLE _stash_opportunity_responses AS SELECT * FROM opportunity_responses ORDER BY rowid;
CREATE TABLE _stash_opportunity_requests AS SELECT * FROM opportunity_requests ORDER BY rowid;
CREATE TABLE _stash_opportunity_alerts AS SELECT * FROM opportunity_alerts ORDER BY rowid;
CREATE TABLE _stash_partner_opportunities AS SELECT * FROM partner_opportunities ORDER BY rowid;
CREATE TABLE _row_counts AS SELECT (SELECT COUNT(*) FROM opportunities) AS opportunities, (SELECT COUNT(*) FROM results) AS results;
DELETE FROM opportunity_responses;
DELETE FROM opportunity_requests;
DELETE FROM opportunity_alerts;
DROP TABLE partner_opportunities;

CREATE TABLE opportunities_new (
  id TEXT PRIMARY KEY,
  country TEXT NOT NULL CHECK (length(country) = 2),
  level_tier TEXT NOT NULL CHECK (level_tier IN ('Amateur', 'High Amateur', 'Entry Semi Pro', 'Semi Pro', 'High Semi Pro', 'Entry Pro', 'Mid-Level Pro', 'College or academy',
    'Low semi pro', 'Semi pro', 'Low pro', 'Mid pro')),
  position TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('trial', 'signing')),
  opportunity_on TEXT NOT NULL,
  passport TEXT NOT NULL CHECK (passport IN ('eu', 'non_eu', 'any')),
  archived_at TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT,
  updated_at TEXT NOT NULL,
  updated_by TEXT,
  status TEXT NOT NULL DEFAULT 'closed' CHECK (status IN ('open', 'closed')),
  division TEXT CHECK (division IS NULL OR length(division) <= 40),
  positions_json TEXT,
  age_min INTEGER CHECK (age_min IS NULL OR age_min BETWEEN 10 AND 60),
  age_max INTEGER CHECK (age_max IS NULL OR age_max BETWEEN 10 AND 60),
  timing TEXT CHECK (timing IS NULL OR length(timing) <= 40),
  salary TEXT CHECK (salary IS NULL OR length(salary) <= 40),
  perks TEXT CHECK (perks IS NULL OR length(perks) <= 120),
  requirements TEXT CHECK (requirements IS NULL OR length(requirements) <= 200),
  bank_id TEXT REFERENCES opportunity_bank(id)
);
INSERT INTO opportunities_new (id, country, level_tier, position, kind, opportunity_on, passport, archived_at, created_at, created_by, updated_at, updated_by, status, division, positions_json, age_min, age_max, timing, salary,
    perks, requirements, bank_id)
  SELECT id, country, COALESCE((SELECT new_name FROM _level_names WHERE old_name = lower(trim(level_tier))), level_tier), position, kind, opportunity_on, passport, archived_at, created_at, created_by, updated_at, updated_by, status, division, positions_json, age_min, age_max, timing, salary,
    perks, requirements, bank_id FROM opportunities ORDER BY rowid;
DROP TABLE opportunities;
ALTER TABLE opportunities_new RENAME TO opportunities;
CREATE INDEX opportunities_recent ON opportunities(opportunity_on) WHERE archived_at IS NULL;
CREATE INDEX opportunities_open ON opportunities(status, opportunity_on) WHERE archived_at IS NULL;
CREATE INDEX idx_opportunities_created ON opportunities(created_at);
CREATE INDEX opportunities_bank_id ON opportunities(bank_id) WHERE bank_id IS NOT NULL;

CREATE TABLE partner_opportunities (
  id TEXT PRIMARY KEY,
  partner_id TEXT NOT NULL REFERENCES partners(id),
  submitted_by TEXT NOT NULL,
  country TEXT NOT NULL CHECK (length(country) = 2 AND country = upper(country)),
  team TEXT NOT NULL CHECK (length(team) BETWEEN 1 AND 80),
  positions_json TEXT NOT NULL CHECK (json_valid(positions_json) AND json_array_length(positions_json) BETWEEN 1 AND 4),
  passport TEXT NOT NULL CHECK (passport IN ('eu', 'non_eu', 'any')),
  kind TEXT NOT NULL CHECK (kind IN ('trial', 'signing')),
  level_tier TEXT NOT NULL CHECK (level_tier IN ('Amateur', 'High Amateur', 'Entry Semi Pro', 'Semi Pro', 'High Semi Pro', 'Entry Pro', 'Mid-Level Pro', 'College or academy',
    'Low semi pro', 'Semi pro', 'Low pro', 'Mid pro')),
  offer TEXT CHECK (offer IS NULL OR length(offer) <= 200),
  notes TEXT CHECK (notes IS NULL OR length(notes) <= 1000),
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'published', 'declined')),
  decline_reason TEXT CHECK (decline_reason IS NULL OR length(decline_reason) <= 500),
  opportunity_id TEXT REFERENCES opportunities(id),
  decided_by TEXT,
  decided_at TEXT,
  created_at TEXT NOT NULL
);
INSERT INTO partner_opportunities (id, partner_id, submitted_by, country, team, positions_json, passport, kind, level_tier, offer, notes, status, decline_reason, opportunity_id, decided_by, decided_at, created_at)
  SELECT id, partner_id, submitted_by, country, team, positions_json, passport, kind, COALESCE((SELECT new_name FROM _level_names WHERE old_name = lower(trim(level_tier))), level_tier), offer, notes, status, decline_reason, opportunity_id, decided_by, decided_at, created_at FROM _stash_partner_opportunities ORDER BY rowid;
CREATE INDEX idx_partner_opportunities_partner ON partner_opportunities(partner_id, created_at);
CREATE INDEX idx_partner_opportunities_status ON partner_opportunities(status, created_at);

INSERT INTO opportunity_requests SELECT * FROM _stash_opportunity_requests ORDER BY rowid;
INSERT INTO opportunity_responses SELECT * FROM _stash_opportunity_responses ORDER BY rowid;
INSERT INTO opportunity_alerts SELECT * FROM _stash_opportunity_alerts ORDER BY rowid;

CREATE TABLE results_new (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 20),
  country TEXT NOT NULL CHECK (length(country) = 2),
  level_tier TEXT NOT NULL CHECK (level_tier IN ('Amateur', 'High Amateur', 'Entry Semi Pro', 'Semi Pro', 'High Semi Pro', 'Entry Pro', 'Mid-Level Pro', 'College or academy',
    'Low semi pro', 'Semi pro', 'Low pro', 'Mid pro')),
  outcome TEXT NOT NULL CHECK (outcome IN ('signed_paid', 'signed', 'trial')),
  result_month TEXT NOT NULL CHECK (length(result_month) = 7),
  permission_confirmed INTEGER NOT NULL DEFAULT 0 CHECK (permission_confirmed IN (0, 1)),
  permission_confirmed_at TEXT,
  permission_confirmed_by TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT,
  updated_at TEXT NOT NULL,
  updated_by TEXT,
  video_url TEXT CHECK (video_url IS NULL OR (video_url LIKE 'https://%' AND length(video_url) <= 500)),
  route_from TEXT CHECK (route_from IS NULL OR route_from IN ('scandinavia', 'central_europe', 'eastern_europe', 'western_europe', 'uk_ireland', 'north_america', 'asia', 'oceania')),
  route_to TEXT CHECK (route_to IS NULL OR route_to IN ('scandinavia', 'central_europe', 'eastern_europe', 'western_europe', 'uk_ireland', 'north_america', 'asia', 'oceania')),
  level_tag TEXT CHECK (level_tag IS NULL OR level_tag IN ('Amateur', 'High Amateur', 'Entry Semi Pro', 'Semi Pro', 'High Semi Pro', 'Entry Pro', 'Mid-Level Pro', 'College or academy',
    'Low semi pro', 'Semi pro', 'Low pro', 'Mid pro')),
  target_from TEXT CHECK (target_from IS NULL OR target_from IN ('target_western_europe', 'target_southern_europe', 'target_central_eastern_europe', 'target_nordics',
    'target_baltics', 'target_north_america', 'target_central_america', 'target_middle_east', 'target_asia', 'target_australia_new_zealand')),
  target_to TEXT CHECK (target_to IS NULL OR target_to IN ('target_western_europe', 'target_southern_europe', 'target_central_eastern_europe', 'target_nordics',
    'target_baltics', 'target_north_america', 'target_central_america', 'target_middle_east', 'target_asia', 'target_australia_new_zealand'))
);
INSERT INTO results_new (id, label, country, level_tier, outcome, result_month, permission_confirmed, permission_confirmed_at, permission_confirmed_by, archived_at, created_at, created_by, updated_at, updated_by, video_url,
    route_from, route_to, level_tag, target_from, target_to)
  SELECT id, label, country, COALESCE((SELECT new_name FROM _level_names WHERE old_name = lower(trim(level_tier))), level_tier), outcome, result_month, permission_confirmed, permission_confirmed_at, permission_confirmed_by, archived_at, created_at, created_by, updated_at, updated_by, video_url,
    route_from, route_to, COALESCE((SELECT new_name FROM _level_names WHERE old_name = lower(trim(level_tag))), level_tag), target_from, target_to FROM results ORDER BY rowid;
DROP TABLE results;
ALTER TABLE results_new RENAME TO results;
CREATE INDEX results_shown ON results(result_month) WHERE archived_at IS NULL AND permission_confirmed = 1;

-- A lost row stops the migration here (the CHECK fails) and D1 rolls the whole file back.
CREATE TABLE _rows_kept (kept INTEGER NOT NULL CHECK (kept = 1));
INSERT INTO _rows_kept
  SELECT (SELECT COUNT(*) FROM opportunities) = opportunities AND (SELECT COUNT(*) FROM results) = results
    AND (SELECT COUNT(*) FROM partner_opportunities) = (SELECT COUNT(*) FROM _stash_partner_opportunities)
    AND (SELECT COUNT(*) FROM opportunity_requests) = (SELECT COUNT(*) FROM _stash_opportunity_requests)
    AND (SELECT COUNT(*) FROM opportunity_responses) = (SELECT COUNT(*) FROM _stash_opportunity_responses)
    AND (SELECT COUNT(*) FROM opportunity_alerts) = (SELECT COUNT(*) FROM _stash_opportunity_alerts) FROM _row_counts;
DROP TABLE _rows_kept;
DROP TABLE _row_counts;
DROP TABLE _stash_opportunity_responses;
DROP TABLE _stash_opportunity_requests;
DROP TABLE _stash_opportunity_alerts;
DROP TABLE _stash_partner_opportunities;

-- Free text before the tiers can be in any case ("semi PRO"); a text that is not exactly a tier's name stays as it is.
UPDATE payment_plans SET playing_level = COALESCE((SELECT new_name FROM _level_names WHERE old_name = lower(trim(playing_level))), playing_level)
  WHERE lower(trim(playing_level)) IN (SELECT old_name FROM _level_names);
UPDATE plan_pathway SET window1_level = COALESCE((SELECT new_name FROM _level_names WHERE old_name = lower(trim(window1_level))), window1_level)
  WHERE lower(trim(window1_level)) IN (SELECT old_name FROM _level_names);
UPDATE plan_pathway SET window2_level = COALESCE((SELECT new_name FROM _level_names WHERE old_name = lower(trim(window2_level))), window2_level)
  WHERE lower(trim(window2_level)) IN (SELECT old_name FROM _level_names);
UPDATE player_markets SET level_tier = COALESCE((SELECT new_name FROM _level_names WHERE old_name = lower(trim(level_tier))), level_tier)
  WHERE lower(trim(level_tier)) IN (SELECT old_name FROM _level_names);
UPDATE player_contacts SET list_json = json_set(list_json, '$.level', (SELECT new_name FROM _level_names WHERE old_name = lower(trim(json_extract(list_json, '$.level')))))
  WHERE CASE WHEN json_valid(list_json) THEN lower(trim(json_extract(list_json, '$.level'))) END IN (SELECT old_name FROM _level_names);
-- A saved Players view keeps its filter as a query string of at most 2000 characters. A view that would be longer keeps the old name, which the page reads as its new tier.
UPDATE player_views SET query = renamed.query FROM (
    SELECT id, substr(text, 2, length(text) - 2) AS query FROM (
      SELECT id, replace(replace(replace(replace('&' || query || '&', '&level=Low+semi+pro&', '&level=Entry+Semi+Pro&'), '&level=Semi+pro&', '&level=Semi+Pro&'), '&level=Low+pro&', '&level=Entry+Pro&'), '&level=Mid+pro&', '&level=Mid-Level+Pro&') AS text
      FROM player_views)
  ) AS renamed WHERE renamed.id = player_views.id AND renamed.query <> player_views.query AND length(renamed.query) <= 2000;
UPDATE plan_events SET detail_json = replace(replace(replace(replace(detail_json, '"Low semi pro"', '"Entry Semi Pro"'), '"Semi pro"', '"Semi Pro"'), '"Low pro"', '"Entry Pro"'), '"Mid pro"', '"Mid-Level Pro"')
  WHERE kind IN ('market_added', 'market_updated', 'market_removed');
-- Only the fields that hold a tier: the closer's own words (playingLevelDetail) can be the same text.
UPDATE payment_plans SET letter_snapshot_json = json_replace(letter_snapshot_json,
    '$.personalised.playingLevel', COALESCE((SELECT new_name FROM _level_names WHERE old_name = lower(trim(json_extract(letter_snapshot_json, '$.personalised.playingLevel')))), json_extract(letter_snapshot_json, '$.personalised.playingLevel')),
    '$.pathway.nowLevel', COALESCE((SELECT new_name FROM _level_names WHERE old_name = lower(trim(json_extract(letter_snapshot_json, '$.pathway.nowLevel')))), json_extract(letter_snapshot_json, '$.pathway.nowLevel')),
    '$.pathway.window1.level', COALESCE((SELECT new_name FROM _level_names WHERE old_name = lower(trim(json_extract(letter_snapshot_json, '$.pathway.window1.level')))), json_extract(letter_snapshot_json, '$.pathway.window1.level')),
    '$.pathway.window2.level', COALESCE((SELECT new_name FROM _level_names WHERE old_name = lower(trim(json_extract(letter_snapshot_json, '$.pathway.window2.level')))), json_extract(letter_snapshot_json, '$.pathway.window2.level')))
  WHERE json_valid(letter_snapshot_json) AND letter_sent_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM scheduled_sends s WHERE s.key = 'activation:letter:' || payment_plans.submission_id AND s.completed_at IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM plan_versions v WHERE v.submission_id = payment_plans.submission_id);
DROP TABLE _level_names;
