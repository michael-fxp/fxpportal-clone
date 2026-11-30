-- Issue #337 (PRD "Email redesign (Black Card)", PR D, email 27; Senior Developer decisions 10 and 11): the versions of a plan that a closer or an admin changed before payment.
-- Version 1 is the plan as it was before its first change (its letter key is the letter already sent, when one is stored); each change adds the next version. `values_json` holds
-- the program, the payment option and the amounts of that version; `letter_key` and `letter_hash` are its own letter PDF in the private bucket (letters/<submission>/<letter
-- number>-V<n>.pdf), set once the PDF is stored. The newest version with a key is the current letter (`letter_files` points to it); earlier PDFs are kept. Additive only.
CREATE TABLE plan_versions (
  submission_id TEXT NOT NULL REFERENCES payment_plans(submission_id),
  version INTEGER NOT NULL,
  values_json TEXT NOT NULL,
  letter_key TEXT,
  letter_hash TEXT,
  changed_by TEXT NOT NULL,
  changed_at TEXT NOT NULL,
  PRIMARY KEY (submission_id, version)
);
