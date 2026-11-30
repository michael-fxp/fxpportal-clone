-- Issue #243 (Portal Pack ch. 5 §3 and §4, the Pack wins over Addendum A): the struggles become the pack's 7 tick boxes and the target regions the pack's 8.
-- Reversible: every value this migration changes is first copied, as it was, into the three *_addendum_backup tables below (kept until an owner decides to drop them).
-- Production runs this only with a release the owner approves. Sent letters do not change (letter_snapshot_json is frozen), nor does a saved letter_opening.

-- 1. Backups of the Addendum A values.
CREATE TABLE player_goals_addendum_backup (
  submission_id TEXT PRIMARY KEY,
  regions_json TEXT NOT NULL,
  struggles_json TEXT NOT NULL,
  backed_up_at TEXT NOT NULL
);
INSERT INTO player_goals_addendum_backup(submission_id, regions_json, struggles_json, backed_up_at)
  SELECT submission_id, regions_json, struggles_json, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM player_goals;
CREATE TABLE country_regions_addendum_backup (
  country TEXT PRIMARY KEY,
  region TEXT,
  updated_at TEXT NOT NULL,
  updated_by TEXT,
  backed_up_at TEXT NOT NULL
);
INSERT INTO country_regions_addendum_backup(country, region, updated_at, updated_by, backed_up_at)
  SELECT country, region, updated_at, updated_by, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM country_regions;
CREATE TABLE struggle_lines_addendum_backup (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  problem_line TEXT NOT NULL,
  fix_line TEXT NOT NULL,
  fix_group INTEGER NOT NULL,
  sort_order INTEGER NOT NULL,
  active INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT,
  backed_up_at TEXT NOT NULL
);
INSERT INTO struggle_lines_addendum_backup(key, label, problem_line, fix_line, fix_group, sort_order, active, created_at, updated_at, updated_by, backed_up_at)
  SELECT key, label, problem_line, fix_line, fix_group, sort_order, active, created_at, updated_at, updated_by, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM struggle_lines;

-- 2. The Line library: the 9 Addendum rows are deactivated (not deleted) and sorted after the pack rows. The 7 pack rows use the pack's "What we found" and
-- "What we do about it" copy word for word, as the letter table prints it. Fix groups: 1 video and CV, 2 targeting, 3 contacts and transparency. Sort order is pack order.
UPDATE struggle_lines SET active = 0, sort_order = 100 + sort_order, updated_at = '2026-11-24T00:00:00.000Z', updated_by = NULL
  WHERE key IN ('no_cv_video', 'no_game_time', 'unsure_leagues', 'passport_visa', 'without_club', 'injury_break', 'age', 'clubs_no_reply', 'let_down');
INSERT INTO struggle_lines(key, label, problem_line, fix_line, fix_group, sort_order, active, created_at, updated_at) VALUES
  ('no_mens_minutes', 'No men''s minutes', 'No men''s minutes on your CV yet', 'We target clubs that give young players first team minutes, so your next season builds real numbers.', 2, 1, 1, '2026-11-24T00:00:00.000Z', '2026-11-24T00:00:00.000Z'),
  ('weak_video', 'Weak or no video', 'Your current clips do not show your full level', 'We rebuild your highlight video around your best actions, edited and labelled the way scouts watch them.', 1, 2, 1, '2026-11-24T00:00:00.000Z', '2026-11-24T00:00:00.000Z'),
  ('no_network', 'No network', 'No direct contacts with clubs abroad', 'Your profile goes to clubs and scouts across our network, with curated shortlists for your level.', 3, 3, 1, '2026-11-24T00:00:00.000Z', '2026-11-24T00:00:00.000Z'),
  ('passport_limits', 'Passport limits', 'Your passport limits some leagues', 'We focus on leagues and clubs where your passport works for you, not against you.', 2, 4, 1, '2026-11-24T00:00:00.000Z', '2026-11-24T00:00:00.000Z'),
  ('unsure_level', 'Unsure of level', 'You are not sure where your level fits', 'We place you against the right tier and adjust from real club feedback.', 2, 5, 1, '2026-11-24T00:00:00.000Z', '2026-11-24T00:00:00.000Z'),
  ('bad_experience', 'Bad past experience', 'Past agents or trials did not deliver', 'You see every step in your portal: your status, your opportunities and club feedback.', 3, 6, 1, '2026-11-24T00:00:00.000Z', '2026-11-24T00:00:00.000Z'),
  ('free_agent', 'Free agent or released', 'You are without a club right now', 'We move fast on clubs that need players this window.', 2, 7, 1, '2026-11-24T00:00:00.000Z', '2026-11-24T00:00:00.000Z');

-- 3. Saved struggles (lib/struggles.ts mapLegacyStruggles): old keys mapped, Injury or a break and Age dropped, "other" and unknown-to-the-map pack keys kept,
-- tick order kept, repeats removed. struggle_other and the Other lines stay as they are.
CREATE TABLE migration_0059_struggle_map (old TEXT PRIMARY KEY, new TEXT NOT NULL);
INSERT INTO migration_0059_struggle_map(old, new) VALUES
  ('no_cv_video', 'weak_video'), ('no_game_time', 'no_mens_minutes'), ('unsure_leagues', 'unsure_level'), ('passport_visa', 'passport_limits'), ('without_club', 'free_agent'),
  ('clubs_no_reply', 'no_network'), ('let_down', 'bad_experience'), ('other', 'other'),
  ('no_mens_minutes', 'no_mens_minutes'), ('weak_video', 'weak_video'), ('no_network', 'no_network'), ('passport_limits', 'passport_limits'), ('unsure_level', 'unsure_level'),
  ('bad_experience', 'bad_experience'), ('free_agent', 'free_agent');
UPDATE player_goals SET struggles_json = (
  SELECT json_group_array(new) FROM (
    SELECT m.new AS new, MIN(CAST(j.key AS INTEGER)) AS first FROM json_each(player_goals.struggles_json) j JOIN migration_0059_struggle_map m ON m.old = j.value
    GROUP BY m.new ORDER BY first
  )
) WHERE json_valid(struggles_json) AND json_type(struggles_json) = 'array';
DROP TABLE migration_0059_struggle_map;

-- 4. Saved target regions (lib/regions.ts mapLegacyRegions): Scandinavia and the Baltics to Scandinavia, Europe to the 4 European regions, Australia and NZ (oceania),
-- North America and Asia unchanged, Open to anywhere to all 8. Tick order kept (a region that becomes several keeps pack order), repeats removed.
CREATE TABLE migration_0059_region_map (old TEXT NOT NULL, new TEXT NOT NULL, position INTEGER NOT NULL, PRIMARY KEY (old, new));
INSERT INTO migration_0059_region_map(old, new, position) VALUES
  ('nordic_baltic', 'scandinavia', 0), ('north_america', 'north_america', 0), ('oceania', 'oceania', 0), ('asia', 'asia', 0),
  ('europe', 'central_europe', 0), ('europe', 'eastern_europe', 1), ('europe', 'western_europe', 2), ('europe', 'uk_ireland', 3),
  ('anywhere', 'scandinavia', 0), ('anywhere', 'central_europe', 1), ('anywhere', 'eastern_europe', 2), ('anywhere', 'western_europe', 3), ('anywhere', 'uk_ireland', 4),
  ('anywhere', 'north_america', 5), ('anywhere', 'asia', 6), ('anywhere', 'oceania', 7),
  ('scandinavia', 'scandinavia', 0), ('central_europe', 'central_europe', 0), ('eastern_europe', 'eastern_europe', 0), ('western_europe', 'western_europe', 0),
  ('uk_ireland', 'uk_ireland', 0);
UPDATE player_goals SET regions_json = (
  SELECT json_group_array(new) FROM (
    SELECT m.new AS new, MIN(CAST(j.key AS INTEGER) * 10 + m.position) AS first FROM json_each(player_goals.regions_json) j JOIN migration_0059_region_map m ON m.old = j.value
    GROUP BY m.new ORDER BY first
  )
) WHERE json_valid(regions_json) AND json_type(regions_json) = 'array';
DROP TABLE migration_0059_region_map;

-- 5. country_regions rebuilt with the 8 values (SQLite cannot alter a CHECK). Overrides (lib/regions.ts mapLegacyOverride): nordic_baltic to scandinavia; europe to the
-- country's European region by the code map (regionOf), else central_europe; north_america, oceania and asia unchanged; NULL (no region) stays NULL.
CREATE TABLE country_regions_new (
  country TEXT PRIMARY KEY CHECK (length(country) = 2 AND country = upper(country)),
  region TEXT CHECK (region IS NULL OR region IN ('scandinavia', 'central_europe', 'eastern_europe', 'western_europe', 'uk_ireland', 'north_america', 'asia', 'oceania')),
  updated_at TEXT NOT NULL,
  updated_by TEXT
);
INSERT INTO country_regions_new(country, region, updated_at, updated_by)
  SELECT country, CASE
    WHEN region IS NULL THEN NULL
    WHEN region = 'nordic_baltic' THEN 'scandinavia'
    WHEN region = 'europe' THEN CASE
      WHEN country IN ('GB', 'IE', 'IM', 'JE', 'GG') THEN 'uk_ireland'
      WHEN country IN ('FR', 'BE', 'NL', 'LU', 'MC', 'ES', 'PT', 'AD', 'IT', 'SM', 'VA', 'MT', 'GI') THEN 'western_europe'
      WHEN country IN ('HR', 'BA', 'RS', 'ME', 'MK', 'AL', 'XK', 'GR', 'CY', 'BG', 'RO', 'MD', 'UA', 'BY', 'RU', 'TR', 'GE', 'AM', 'AZ', 'IL') THEN 'eastern_europe'
      ELSE 'central_europe' END
    WHEN region IN ('north_america', 'oceania', 'asia') THEN region
    ELSE NULL END, updated_at, updated_by
  FROM country_regions;
DROP TABLE country_regions;
ALTER TABLE country_regions_new RENAME TO country_regions;
