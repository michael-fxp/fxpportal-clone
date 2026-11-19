-- Issue #152, "Acceptance Letter: personalised fields" (plan 0109). Additive only: every existing plan keeps its rows and values; the new columns start NULL, which marks a
-- legacy plan (it keeps the plain letter, see the Fallbacks section of the issue).
-- 1. The closer setup fields of the letter (rows 4, 6 to 10), the route and the chosen case study copied onto the plan (rows 17 and 18), so later library edits never change a
--    resend or a copy. case_study_choice is 'none' for an explicit "no case study", else the story id.
-- 2. Row 14: the offer deadline as a UTC instant plus the player's IANA zone and the local time the closer entered. offer_expires_on stays the local date (old plans: date only,
--    the deadline is the end of that day in the business time zone).
-- 3. The letter snapshot (rows 1, 11, 12, 14): the issue date and the worded letter, saved before the first delivery attempt and frozen once the player letter is sent.
-- 4. case_studies: the case study library (route, package, at most one package default).
ALTER TABLE payment_plans ADD COLUMN strategy_call_on TEXT;
ALTER TABLE payment_plans ADD COLUMN letter_goal TEXT;
ALTER TABLE payment_plans ADD COLUMN playing_level TEXT;
ALTER TABLE payment_plans ADD COLUMN playing_level_detail TEXT;
ALTER TABLE payment_plans ADD COLUMN target_level TEXT;
ALTER TABLE payment_plans ADD COLUMN first_move TEXT;
ALTER TABLE payment_plans ADD COLUMN pathway_text TEXT;
ALTER TABLE payment_plans ADD COLUMN route_key TEXT;
ALTER TABLE payment_plans ADD COLUMN case_study_choice TEXT;
ALTER TABLE payment_plans ADD COLUMN case_study_name TEXT;
ALTER TABLE payment_plans ADD COLUMN case_study_text TEXT;
ALTER TABLE payment_plans ADD COLUMN case_study_url TEXT CHECK (case_study_url IS NULL OR case_study_url LIKE 'https://%');
ALTER TABLE payment_plans ADD COLUMN case_study_match INTEGER CHECK (case_study_match IS NULL OR case_study_match IN (0, 1));
ALTER TABLE payment_plans ADD COLUMN offer_expires_time TEXT;
ALTER TABLE payment_plans ADD COLUMN offer_zone TEXT;
ALTER TABLE payment_plans ADD COLUMN offer_deadline_at TEXT;
ALTER TABLE payment_plans ADD COLUMN letter_issued_on TEXT;
ALTER TABLE payment_plans ADD COLUMN letter_snapshot_json TEXT;

CREATE TABLE IF NOT EXISTS case_studies (
  id TEXT PRIMARY KEY,
  route_key TEXT NOT NULL,
  package TEXT NOT NULL CHECK (package IN ('one_window', 'two_window')),
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  text TEXT NOT NULL CHECK (length(trim(text)) BETWEEN 1 AND 300),
  url TEXT NOT NULL CHECK (url LIKE 'https://%'),
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS case_studies_route_package ON case_studies(route_key, package);
CREATE UNIQUE INDEX IF NOT EXISTS case_studies_one_default ON case_studies(package) WHERE is_default = 1;
