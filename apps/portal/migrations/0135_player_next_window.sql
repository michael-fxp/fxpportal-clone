-- Issue #794 (epic #787): a completed player's next window. One row per player account, written only when an admin sets something. Add-only.
-- placed: 'stage' follows the journey stage (Signed is placed); 'placed' and 'not_placed' are the admin's own answer and never move the stage.
-- price_minor: the player's own price in EUR cents. NULL: the default price for a placed player, no price for anyone else. Nothing is charged from it.
CREATE TABLE player_next_window (
  account_id TEXT PRIMARY KEY REFERENCES account(id) ON DELETE CASCADE,
  placed TEXT NOT NULL DEFAULT 'stage' CHECK (placed IN ('stage', 'placed', 'not_placed')),
  price_minor INTEGER CHECK (price_minor IS NULL OR price_minor > 0),
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
