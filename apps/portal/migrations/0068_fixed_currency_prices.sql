-- Issue #257, fixed or live-rate pricing per currency. Additive only: payment_plans is at the column limit, so the settings live in side tables and the offer keeps
-- using payment_plans.fx_rates_json (the lock now also records, per currency, the mode and the fixed amounts).
-- 1. price_currency_modes: one row per foreign currency FXP receives, 'live' (today's Airwallex conversion from EUR) or 'fixed' (the admin's amount per Price Book row).
--    Every currency starts on 'live', so nothing changes until an admin switches one.
-- 2. price_book_fixed: the fixed full price, first payment and second payment of one Price Book row in one currency, in that currency's minor units.
-- 3. price_book_fixed_log: every mode switch and fixed amount change, with who made it and when (detail_json: the old and new values).
CREATE TABLE price_currency_modes (
  currency TEXT PRIMARY KEY CHECK (currency IN ('GBP', 'USD', 'CAD', 'AUD', 'NZD', 'SGD', 'AED', 'ILS', 'MXN')),
  mode TEXT NOT NULL DEFAULT 'live' CHECK (mode IN ('live', 'fixed')),
  updated_at TEXT NOT NULL,
  updated_by TEXT
);
INSERT INTO price_currency_modes(currency, mode, updated_at) VALUES
  ('GBP', 'live', '2026-11-26T00:00:00.000Z'), ('USD', 'live', '2026-11-26T00:00:00.000Z'), ('CAD', 'live', '2026-11-26T00:00:00.000Z'),
  ('AUD', 'live', '2026-11-26T00:00:00.000Z'), ('NZD', 'live', '2026-11-26T00:00:00.000Z'), ('SGD', 'live', '2026-11-26T00:00:00.000Z'),
  ('AED', 'live', '2026-11-26T00:00:00.000Z'), ('ILS', 'live', '2026-11-26T00:00:00.000Z'), ('MXN', 'live', '2026-11-26T00:00:00.000Z');
CREATE TABLE price_book_fixed (
  row_id TEXT NOT NULL REFERENCES price_book_rows(id),
  currency TEXT NOT NULL CHECK (currency IN ('GBP', 'USD', 'CAD', 'AUD', 'NZD', 'SGD', 'AED', 'ILS', 'MXN')),
  full_minor INTEGER NOT NULL CHECK (full_minor > 0),
  first_minor INTEGER NOT NULL CHECK (first_minor > 0),
  second_minor INTEGER NOT NULL CHECK (second_minor > 0),
  updated_at TEXT NOT NULL,
  updated_by TEXT,
  PRIMARY KEY (row_id, currency)
);
CREATE TABLE price_book_fixed_log (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  actor_id TEXT,
  action TEXT NOT NULL CHECK (action IN ('mode', 'fixed')),
  currency TEXT NOT NULL,
  row_id TEXT,
  detail_json TEXT NOT NULL
);
CREATE INDEX price_book_fixed_log_at ON price_book_fixed_log(at);
