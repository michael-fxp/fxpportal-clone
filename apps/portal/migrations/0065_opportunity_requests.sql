-- Issue #231: live opportunities for live players (Premium Directions screen 10) and the requests players make for them.
-- 1. The Opportunities log (0048) gets the live fields. Every new column is optional except status. Existing rows start closed, so nothing shows on the player page until an
--    admin opens it; the unpaid Home's "recent, 60 days" rule does not read status and stays as it was. Still no club name and no salary.
--    division: league or division text ("Division 2", "III Liga"), never a club name. positions_json: a JSON array of position codes; NULL on older rows, which read `position`
--    (kept as the first position, so the old single position stays readable). age_min / age_max: whole years, either optional. timing: "Arrive early Jan".
ALTER TABLE opportunities ADD COLUMN status TEXT NOT NULL DEFAULT 'closed' CHECK (status IN ('open', 'closed'));
ALTER TABLE opportunities ADD COLUMN division TEXT CHECK (division IS NULL OR length(division) <= 40);
ALTER TABLE opportunities ADD COLUMN positions_json TEXT;
ALTER TABLE opportunities ADD COLUMN age_min INTEGER CHECK (age_min IS NULL OR age_min BETWEEN 10 AND 60);
ALTER TABLE opportunities ADD COLUMN age_max INTEGER CHECK (age_max IS NULL OR age_max BETWEEN 10 AND 60);
ALTER TABLE opportunities ADD COLUMN timing TEXT CHECK (timing IS NULL OR length(timing) <= 40);
CREATE INDEX opportunities_open ON opportunities(status, opportunity_on) WHERE archived_at IS NULL;

-- 2. opportunity_requests: one per player account and opportunity. Requested, then an admin sets Sent to club, Not a fit (a mismatch) or Closed. No withdraw.
CREATE TABLE opportunity_requests (
  id TEXT PRIMARY KEY,
  opportunity_id TEXT NOT NULL REFERENCES opportunities(id),
  account_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'sent_to_club', 'not_a_fit', 'closed')),
  created_at TEXT NOT NULL,
  status_at TEXT NOT NULL,
  status_by TEXT,
  UNIQUE (opportunity_id, account_id)
);
CREATE INDEX idx_opportunity_requests_account ON opportunity_requests(account_id, status, status_at);
CREATE INDEX idx_opportunity_requests_status ON opportunity_requests(status, created_at);

-- 3. opportunity_request_pauses: one row per player account once paused. paused_at set: the server refuses new requests. paused_by NULL: the automatic pause (3 "Not a fit"
--    since unpaused_at). An unpause clears paused_at and sets unpaused_at, so the count starts again.
CREATE TABLE opportunity_request_pauses (
  account_id TEXT PRIMARY KEY REFERENCES account(id) ON DELETE CASCADE,
  paused_at TEXT,
  paused_by TEXT,
  reason TEXT CHECK (reason IS NULL OR length(reason) <= 200),
  unpaused_at TEXT,
  unpaused_by TEXT,
  unpause_reason TEXT CHECK (unpause_reason IS NULL OR length(unpause_reason) <= 200)
);
