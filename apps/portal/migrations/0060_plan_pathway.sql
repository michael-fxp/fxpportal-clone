-- Issue #223 (Portal Pack ch.3 §2 and §3, ch.5 §5): the Pathway section of the closer form. One row per plan. payment_plans is at D1's column limit, so it is a side table
-- (like payment_plan_extras and player_goals). The values are checked in code (lib/pathway.ts); the server works out the letter version and copies the prices on save.
-- The letter snapshot copies them as `pathway` (#224 draws it); a sent snapshot stays frozen.
CREATE TABLE plan_pathway (
  submission_id TEXT PRIMARY KEY REFERENCES payment_plans(submission_id),
  -- The verbal commitment and the proven spender tick (they pick the letter version).
  commitment TEXT NOT NULL CHECK (commitment IN ('undecided', 'leaning_one', 'committed_two')),
  proven_spender INTEGER NOT NULL DEFAULT 0 CHECK (proven_spender IN (0, 1)),
  -- Window 1: a month key (YYYY-01 January, YYYY-07 Summer), the target level (a tier) and the why line's key.
  window1 TEXT NOT NULL,
  window1_level TEXT NOT NULL,
  window1_why TEXT NOT NULL,
  -- Window 2: 6 or 12 months after window 1, a level above window 1 and the why line's key (matched to the timing).
  window2_months INTEGER NOT NULL CHECK (window2_months IN (6, 12)),
  window2_level TEXT NOT NULL,
  window2_why TEXT NOT NULL,
  -- Pure rule (lib/pathway.ts letterVersion): committed_two or proven spender gives two_only, else full. Frozen on save.
  letter_version TEXT NOT NULL CHECK (letter_version IN ('full', 'two_only')),
  -- The One Window and Two Window full prices (EUR cents) from the closer's own Price Book list, frozen on save for the price maths. The server refuses a Full letter
  -- without both (NULL only on a plan made without a Price Book, the tests' legacy path).
  one_window_minor INTEGER,
  two_window_minor INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
