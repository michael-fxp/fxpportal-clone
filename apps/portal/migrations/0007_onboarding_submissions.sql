-- Public onboarding form submissions. Additive: no existing table changes.
-- One row per accepted submission, written only after the GHL contact was created or updated, so a failed
-- submission leaves nothing behind. answers_json holds the validated answers (never the files); files_json lists
-- the private R2 objects (kind, key, original name, size, type) stored under submissions/<id>/ in PORTAL_FILES.
-- ghl_contact_id is a GoHighLevel contact ID, so there is no foreign key. Rows are read by admins only.
CREATE TABLE IF NOT EXISTS onboarding_submissions (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  player_email TEXT NOT NULL,
  guardian_email TEXT,
  ghl_contact_id TEXT NOT NULL,
  answers_json TEXT NOT NULL,
  files_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'received'
);
CREATE INDEX IF NOT EXISTS idx_onboarding_submissions_email ON onboarding_submissions(player_email, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_onboarding_submissions_created ON onboarding_submissions(created_at DESC);
