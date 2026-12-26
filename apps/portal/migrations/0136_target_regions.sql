-- Issue #790: the ten target regions. `country_regions` (0059) and `results.route_from` / `route_to` (0090) accept only the eight older keys, so the new keys get their own storage
-- beside them. Add-only: no table is rebuilt and no stored row changes. The code reads the new value first, else the old one as today's regions (lib/regions.ts).
-- `player_goals.regions_json` has no CHECK, so it takes the new keys as it is.

-- The admin's country to region changes on Window Dates from this release on. region NULL: the admin set the country to no region.
CREATE TABLE country_target_regions (
  country TEXT PRIMARY KEY CHECK (length(country) = 2 AND country = upper(country)),
  region TEXT CHECK (region IS NULL OR region IN ('target_western_europe', 'target_southern_europe', 'target_central_eastern_europe', 'target_nordics', 'target_baltics',
    'target_north_america', 'target_central_america', 'target_middle_east', 'target_asia', 'target_australia_new_zealand')),
  updated_at TEXT NOT NULL,
  updated_by TEXT
);

-- A result's route in the new regions. NULL: the older route_from / route_to, if any, still counts.
ALTER TABLE results ADD COLUMN target_from TEXT CHECK (target_from IS NULL OR target_from IN ('target_western_europe', 'target_southern_europe', 'target_central_eastern_europe', 'target_nordics',
  'target_baltics', 'target_north_america', 'target_central_america', 'target_middle_east', 'target_asia', 'target_australia_new_zealand'));
ALTER TABLE results ADD COLUMN target_to TEXT CHECK (target_to IS NULL OR target_to IN ('target_western_europe', 'target_southern_europe', 'target_central_eastern_europe', 'target_nordics',
  'target_baltics', 'target_north_america', 'target_central_america', 'target_middle_east', 'target_asia', 'target_australia_new_zealand'));
