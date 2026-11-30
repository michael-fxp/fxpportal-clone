-- Issue #229: the player's status stage (Home's "YOUR STATUS"), one row per player account. Stage 1 "Profile live" is automatic (payment_plan_extras.profile_live_at,
-- or an old-flow player whose steps are all done) and needs no row. An admin sets stages 2 to 5 (Actively being presented, In discussions, Offer stage, Signed) on the
-- player record; moving back is allowed (stage 1 clears the admin stage). Each change is logged to plan_events on the player's newest submission and notifies the player.
CREATE TABLE player_stages (
  account_id TEXT PRIMARY KEY REFERENCES account(id) ON DELETE CASCADE,
  stage INTEGER NOT NULL CHECK (stage BETWEEN 1 AND 5),
  set_at TEXT NOT NULL,
  set_by TEXT
);
