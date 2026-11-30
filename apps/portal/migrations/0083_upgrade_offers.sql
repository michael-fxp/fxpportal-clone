-- Issue #337 (PRD "Email redesign (Black Card)", PR C, email 23; Senior Developer decisions 7 and 9): the Two Window upgrade offer of a One Window plan.
-- One row per plan, written the first time one of its player's videos reaches Player review, and only when the plan has an upgrade price (`membershipUpgradePrice`).
-- `opened_at` is the start, `closes_at` the start plus 3 days (UTC ISO times); the price is frozen in minor units with its currency. Closing changes only the email and the
-- "Offer ends" line on the Membership card: requesting the upgrade stays possible (membership_upgrade_requests). Additive only.
CREATE TABLE upgrade_offers (
  submission_id TEXT PRIMARY KEY REFERENCES payment_plans(submission_id),
  video_id TEXT NOT NULL,
  opened_at TEXT NOT NULL,
  closes_at TEXT NOT NULL,
  price_minor INTEGER NOT NULL,
  currency TEXT NOT NULL
);
