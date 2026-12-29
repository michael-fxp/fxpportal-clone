-- Issue #862: every status staff set on a player's opportunity request, with the optional staff-only note of a Not a fit. Add-only: nothing in the other tables changes, and the
-- requests decided before this table have no row here. Kept apart from `plan_events`, because a migrated player has no submission to log on and the note must never reach the
-- activity log. Anonymising the player clears the note; the row stays.
-- by_id has no foreign key, so a removed staff account cannot drop a decision.
CREATE TABLE opportunity_request_decisions (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES opportunity_requests(id) ON DELETE CASCADE,
  at TEXT NOT NULL,
  by_id TEXT NOT NULL,
  from_status TEXT NOT NULL CHECK (from_status IN ('requested', 'sent_to_club', 'not_a_fit', 'closed')),
  status TEXT NOT NULL CHECK (status IN ('sent_to_club', 'not_a_fit', 'closed')),
  note TEXT CHECK (note IS NULL OR (status = 'not_a_fit' AND length(note) BETWEEN 1 AND 500))
);
CREATE INDEX idx_opportunity_request_decisions_request ON opportunity_request_decisions(request_id, at);
