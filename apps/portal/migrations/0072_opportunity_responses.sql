-- Issue #267: the new-opportunity alert and the response window. Additive only: opportunity_requests (0065) is not rebuilt; the club's response lives in a side table.
-- 1. opportunity_alerts: one row per opportunity and live player it fits, written when the alert is sent, so a player hears of an opportunity once (re-opening it sends nothing
--    twice). emailed_at: the alert email went out (NULL: skipped or failed; the in-app notice is the record).
CREATE TABLE opportunity_alerts (
  opportunity_id TEXT NOT NULL REFERENCES opportunities(id),
  account_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  emailed_at TEXT,
  PRIMARY KEY (opportunity_id, account_id)
);

-- 2. opportunity_responses: at most one per request. Staff mark "Club responded" on a request that is Sent to club (responded_at); the player has until deadline_at (24 hours)
--    to answer Interested or Not interested. reminded_at: the one reminder 6 hours before the deadline. expired_at: the deadline passed with no answer (logged once).
--    closed_at / outcome: staff closed the request; the outcome is the answer, else no_response.
CREATE TABLE opportunity_responses (
  request_id TEXT PRIMARY KEY REFERENCES opportunity_requests(id) ON DELETE CASCADE,
  responded_at TEXT NOT NULL,
  responded_by TEXT NOT NULL,
  deadline_at TEXT NOT NULL,
  reminded_at TEXT,
  answer TEXT CHECK (answer IS NULL OR answer IN ('interested', 'not_interested')),
  answered_at TEXT,
  expired_at TEXT,
  closed_at TEXT,
  closed_by TEXT,
  outcome TEXT CHECK (outcome IS NULL OR outcome IN ('interested', 'not_interested', 'no_response'))
);
CREATE INDEX idx_opportunity_responses_open ON opportunity_responses(deadline_at) WHERE answer IS NULL;
