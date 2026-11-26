-- Issue #141: the Double Window alert. Additive only: one side table, one row per registration (onboarding_submissions). Nothing is added to payment_plans (at its column limit).
--   first_window_ends_on, program_ends_on: YYYY-MM-DD, set by an admin on /players/[id] (NULL = not set). The alert shows once today (UTC) is after the first date.
--   preferred_window: the player's answer, a lib/pathway.ts window key (YYYY-01 January, YYYY-07 Summer) or 'not_sure'; answered_at is when the player sent it.
--   updated_at / updated_by_user_id: the last admin date change (the player's answer leaves them alone). The row goes with its registration (ON DELETE CASCADE).
CREATE TABLE player_windows (
  submission_id TEXT PRIMARY KEY REFERENCES onboarding_submissions(id) ON DELETE CASCADE,
  first_window_ends_on TEXT,
  program_ends_on TEXT,
  preferred_window TEXT CHECK (preferred_window IS NULL OR preferred_window = 'not_sure' OR preferred_window GLOB '[0-9][0-9][0-9][0-9]-0[17]'),
  answered_at TEXT,
  updated_at TEXT NOT NULL,
  updated_by_user_id TEXT
);
