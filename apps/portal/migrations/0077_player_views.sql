-- Issue #153 (plan 0115 PR C): saved views of the admin Players list. Additive: one new table, no existing table changes and no column is added to payment_plans.
-- Each row is one admin's named view; query is the normalised list query (playerQueryString: tab, search, filters, sort, page size, view, columns; never the page or a selection).
-- Per admin only (another admin never sees or changes it). At most 20 rows per admin, checked in the route.
CREATE TABLE player_views (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 60),
  query TEXT NOT NULL CHECK (length(query) <= 2000),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (account_id, name)
);
