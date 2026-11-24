-- Issue #186: the player picks the second payment date of a Split plan in the portal; club outreach starts once the plan is fully paid.
-- payment_plans is at D1's column limit, so the plan's new fields live in this one-row-per-plan side table (no row = all defaults).
CREATE TABLE payment_plan_extras (
  submission_id TEXT PRIMARY KEY REFERENCES payment_plans(submission_id),
  -- 1 on a plain Split offer made after this release: the first proof needs a picked date (tomorrow to 6 weeks), with no 28-day fallback. 0 (or no row) on older plans and
  -- Custom plans: they keep their stored date, else the first funds + 28 days.
  second_due_pick_required INTEGER NOT NULL DEFAULT 0 CHECK (second_due_pick_required IN (0, 1)),
  -- When the player picked the date (sent with the first proof). A rejected proof keeps the date; the next proof may pick again.
  second_due_picked_at TEXT,
  -- When club outreach started: set once, when the plan is fully paid (Full or paid in full at Funds received; Split when the last payment is recorded in full).
  club_outreach_started_at TEXT
);

-- "Need a different date?": the player's request to move the second payment date, and the funds reviewer's answer. One open request per plan.
CREATE TABLE due_date_requests (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES onboarding_submissions(id),
  seq INTEGER NOT NULL DEFAULT 2,
  requested_on TEXT NOT NULL CHECK (length(requested_on) = 10),
  current_on TEXT,
  reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 1000),
  requested_at TEXT NOT NULL,
  requested_by TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'approved', 'declined')),
  acted_by TEXT,
  acted_at TEXT,
  decline_reason TEXT CHECK (decline_reason IS NULL OR length(decline_reason) BETWEEN 1 AND 1000)
);
CREATE INDEX idx_due_date_requests_submission ON due_date_requests(submission_id, requested_at);
CREATE UNIQUE INDEX uq_due_date_requests_open ON due_date_requests(submission_id) WHERE status = 'open';
