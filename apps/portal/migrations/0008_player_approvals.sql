-- Player Approvals: review status, reviewer and decision history for onboarding submissions.
-- Rebuilds onboarding_submissions because SQLite cannot drop NOT NULL from ghl_contact_id (D1 has no ALTER COLUMN).
-- Every row is copied, the indexes are recreated, and `received` (the only status that existed) becomes pending_review.
-- A submission gets its GHL contact ID only when it is approved, so the column is nullable and approved rows must have one.
-- Migration 0007 is not edited; this file is the only place the table's shape changes.
CREATE TABLE onboarding_submissions_new (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  player_email TEXT NOT NULL,
  guardian_email TEXT,
  ghl_contact_id TEXT,
  answers_json TEXT NOT NULL,
  files_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_review' CHECK (status IN ('pending_review', 'approved', 'changes_requested', 'rejected')),
  submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  version INTEGER NOT NULL DEFAULT 1,
  reviewed_by_user_id TEXT,
  decided_at TEXT,
  decision_reason TEXT CHECK (decision_reason IS NULL OR length(decision_reason) <= 1000),
  CHECK (status <> 'approved' OR ghl_contact_id IS NOT NULL)
);
INSERT INTO onboarding_submissions_new (id, created_at, player_email, guardian_email, ghl_contact_id, answers_json, files_json, status, submitted_at, updated_at, version)
  SELECT id, created_at, player_email, guardian_email, ghl_contact_id, answers_json, files_json,
    CASE WHEN status IN ('approved', 'changes_requested', 'rejected') THEN status ELSE 'pending_review' END,
    CASE WHEN instr(created_at, 'T') > 0 THEN created_at ELSE replace(created_at, ' ', 'T') || 'Z' END,
    CASE WHEN instr(created_at, 'T') > 0 THEN created_at ELSE replace(created_at, ' ', 'T') || 'Z' END,
    1
  FROM onboarding_submissions;
DROP TABLE onboarding_submissions;
ALTER TABLE onboarding_submissions_new RENAME TO onboarding_submissions;
CREATE INDEX IF NOT EXISTS idx_onboarding_submissions_email ON onboarding_submissions(player_email, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_onboarding_submissions_created ON onboarding_submissions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_onboarding_submissions_status ON onboarding_submissions(status, submitted_at DESC);

-- One row per decision, never updated or deleted. Approvals carry the GHL contact ID they wrote; rejections and change requests need a reason.
CREATE TABLE IF NOT EXISTS onboarding_decisions (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES onboarding_submissions(id),
  decision TEXT NOT NULL CHECK (decision IN ('approved', 'changes_requested', 'rejected')),
  from_status TEXT NOT NULL,
  reason TEXT CHECK (reason IS NULL OR length(reason) <= 1000),
  actor_user_id TEXT NOT NULL,
  decided_at TEXT NOT NULL,
  ghl_contact_id TEXT,
  CHECK (decision = 'approved' OR (reason IS NOT NULL AND length(trim(reason)) > 0)),
  CHECK (decision <> 'approved' OR ghl_contact_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_onboarding_decisions_submission ON onboarding_decisions(submission_id, decided_at);
