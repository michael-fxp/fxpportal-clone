-- Issue #198 (Addendum A1): the player's goal (the move, then what it is for), target regions and struggles, confirmed by the closer on the setup form. One row per plan.
-- payment_plans is at D1's column limit, so they live in this side table. Staff only, with one exception: the player's own unpaid Home reads regions_json alone (issue #201)
-- to pick the window countdown and results, and shows only a country name and a date (never a region label). No player page, player API, email or letter reads the other
-- columns (struggle labels never reach the player; the letter gets approved struggle lines through the Line library, #199 and #200). The JSON columns are checked in code (lib/player-goals.ts).
CREATE TABLE player_goals (
  submission_id TEXT PRIMARY KEY REFERENCES payment_plans(submission_id),
  -- One of GOAL_MOVES (lib/player-goals.ts); move_other is the player's words when it is "other", else NULL.
  move_key TEXT NOT NULL,
  move_other TEXT,
  -- JSON arrays of option keys: 1 or 2 purposes; 1 or more regions ("anywhere" only alone); 0 to 2 struggles. The "other" texts beside them.
  purposes_json TEXT NOT NULL,
  purpose_other TEXT,
  regions_json TEXT NOT NULL,
  struggles_json TEXT NOT NULL DEFAULT '[]',
  struggle_other TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
