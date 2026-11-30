-- Issue #233: the Membership page's "Upgrade to Two Window" for a paid One Window member (Premium Directions screen 12). One request per plan: the player asks once, the
-- closer and the admins are told, and nothing about the payment changes. payment_plans is at D1's 100-column limit, so it is a side table (like plan_pathway and
-- payment_plan_extras). Additive only.
-- price_minor and currency: the comeback price the player saw when they asked (lib/membership.ts `membershipUpgradePrice`, provisional until the owner sets it).
-- handled_at: set when the team has dealt with it (NULL: open). The page shows "Request sent" while a row exists.
CREATE TABLE membership_upgrade_requests (
  submission_id TEXT PRIMARY KEY REFERENCES payment_plans(submission_id),
  requested_at TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  price_minor INTEGER NOT NULL CHECK (price_minor > 0),
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  handled_at TEXT
);
