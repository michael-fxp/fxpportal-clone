-- Issue #227: "You are live to clubs". When the player's Window ready score first reached 100 (the profile is live; #229 reuses it as the "Profile live" stage),
-- and when the player first saw the You are live screen on Home. Each is set once, conditionally (WHERE ... IS NULL). payment_plans is at D1's column limit,
-- so both live in the plan's side table (no row = not live).
ALTER TABLE payment_plan_extras ADD COLUMN profile_live_at TEXT;
ALTER TABLE payment_plan_extras ADD COLUMN live_seen_at TEXT;
