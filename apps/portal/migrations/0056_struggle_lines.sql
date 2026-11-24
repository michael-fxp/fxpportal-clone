-- Issue #199 (Addendum A4): the Line library. One row per struggle of the closer form, keyed by the #198 key (lib/struggles.ts). Each row has the problem line and the fix line
-- the letter (#200) uses, and the fix order group (1, 2 or 3). An admin edits the lines, the group, the sort order and active on /line-library; the label is fixed (the GHL
-- prefill matches on it). Rows are never deleted: active = 0 hides the row from the closer form and the GHL prefill; a saved player record keeps its key.
-- "Other, in their words" is not a row. Lines are stored lower-case with no final full stop; the letter capitalises them. Staff only: no player page, API or email reads it.
-- Edits apply to new letters only: a sent letter's letter_snapshot_json is frozen. There is no history table: updated_at and updated_by name the last edit.
CREATE TABLE struggle_lines (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  problem_line TEXT NOT NULL CHECK (length(trim(problem_line)) BETWEEN 1 AND 200),
  fix_line TEXT NOT NULL CHECK (length(trim(fix_line)) BETWEEN 1 AND 200),
  fix_group INTEGER NOT NULL CHECK (fix_group IN (1, 2, 3)),
  sort_order INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT
);

-- The 9 rows of Addendum A4 (v1.1, 22/11/2026), word for word.
INSERT INTO struggle_lines(key, label, problem_line, fix_line, fix_group, sort_order, active, created_at, updated_at) VALUES
  ('no_cv_video', 'No CV or video', 'you don''t have a video yet that shows what you can do', 'we build your highlight video and FXP CV first', 1, 1, 1, '2026-11-24T00:00:00.000Z', '2026-11-24T00:00:00.000Z'),
  ('no_game_time', 'No game time', 'you''ve been training more than playing', 'we target clubs where you''d realistically get minutes', 2, 2, 1, '2026-11-24T00:00:00.000Z', '2026-11-24T00:00:00.000Z'),
  ('unsure_leagues', 'Unsure which leagues', 'you''re not sure which leagues fit your level', 'we match your shortlist to your level, passport and goal', 2, 3, 1, '2026-11-24T00:00:00.000Z', '2026-11-24T00:00:00.000Z'),
  ('passport_visa', 'Passport or visa limits', 'your passport has narrowed where you can play', 'we only go after routes your passport actually allows', 2, 4, 1, '2026-11-24T00:00:00.000Z', '2026-11-24T00:00:00.000Z'),
  ('without_club', 'Without a club', 'you''re without a club right now', 'we work to the window dates for the regions you''ve picked', 2, 5, 1, '2026-11-24T00:00:00.000Z', '2026-11-24T00:00:00.000Z'),
  ('injury_break', 'Injury or a break', 'you''re coming back from time out of the game', 'we build your profile around where you are now, not where you were', 2, 6, 1, '2026-11-24T00:00:00.000Z', '2026-11-24T00:00:00.000Z'),
  ('age', 'Age', 'you''ve started to feel the clock', 'we focus on markets that still sign players at your age', 2, 7, 1, '2026-11-24T00:00:00.000Z', '2026-11-24T00:00:00.000Z'),
  ('clubs_no_reply', 'Clubs don''t reply', 'you''ve messaged clubs that never came back to you', 'we go through people who already know those clubs, not cold emails', 3, 8, 1, '2026-11-24T00:00:00.000Z', '2026-11-24T00:00:00.000Z'),
  ('let_down', 'Let down before', 'you''ve been let down before by someone who promised doors and didn''t open them', 'you''ll see where your profile stands at every stage in your portal', 3, 9, 1, '2026-11-24T00:00:00.000Z', '2026-11-24T00:00:00.000Z');
