-- Plan 0034: the copy of the GHL contacts that the suggest search reads, and one row per refresh run.
-- search_contact holds the contacts as GHL has them plus lowercase copies (the *_lc columns) that the prefix search ranges over.
-- run_id is the run that last wrote the row: the run's final step deletes every row another run wrote, so contacts removed in GHL disappear.
CREATE TABLE search_contact (
  id TEXT PRIMARY KEY,
  first_name TEXT NOT NULL DEFAULT '',
  last_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  first_name_lc TEXT NOT NULL DEFAULT '',
  last_name_lc TEXT NOT NULL DEFAULT '',
  email_lc TEXT NOT NULL DEFAULT '',
  run_id TEXT NOT NULL
);
CREATE INDEX search_contact_first_name_lc ON search_contact(first_name_lc);
CREATE INDEX search_contact_last_name_lc ON search_contact(last_name_lc);
CREATE INDEX search_contact_email_lc ON search_contact(email_lc);
CREATE INDEX search_contact_run_id ON search_contact(run_id);

-- One row per run (hourly cron or seed). Times are epoch milliseconds. A run is running until its last step marks it done, or failed.
CREATE TABLE search_index_runs (
  id TEXT PRIMARY KEY,
  "trigger" TEXT NOT NULL CHECK ("trigger" IN ('cron', 'seed')),
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  status TEXT NOT NULL CHECK (status IN ('running', 'done', 'failed')),
  pages_done INTEGER NOT NULL DEFAULT 0,
  contacts_indexed INTEGER NOT NULL DEFAULT 0,
  failures INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX search_index_runs_status ON search_index_runs(status, started_at);
