-- Issue #279: GDPR basics. Side tables only (payment_plans is at D1's 100-column limit). Additive: no existing table or row changes.
-- privacy_consents: one row per consent given, with the policy version (lib/privacy.ts PRIVACY_VERSION) and the time. Keyed by the registration (the closer tick and the
-- payment link tick, given before the player has an account) or by the account (the guardian tick in Settings). actor_account_id: who ticked (the closer, or the player);
-- NULL for the payment link, which has no session. respondent: who the tick says agreed; guardian_agreed = 1 when the guardian agreed (players aged 16 or under).
CREATE TABLE privacy_consents (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('closer_tick', 'pay_form_tick', 'guardian')),
  version TEXT NOT NULL CHECK (length(version) BETWEEN 1 AND 100),
  accepted_at TEXT NOT NULL,
  actor_account_id TEXT,
  submission_id TEXT REFERENCES onboarding_submissions(id),
  account_id TEXT REFERENCES account(id),
  respondent TEXT NOT NULL CHECK (respondent IN ('player', 'guardian')),
  guardian_agreed INTEGER NOT NULL DEFAULT 0 CHECK (guardian_agreed IN (0, 1)),
  CHECK (submission_id IS NOT NULL OR account_id IS NOT NULL)
);
CREATE INDEX privacy_consents_submission ON privacy_consents(submission_id);
CREATE INDEX privacy_consents_account ON privacy_consents(account_id);

-- deletion_requests: a player's "Ask to delete my account". One open request per player (the partial unique index). An admin anonymises the player by hand from the
-- request (status anonymised); nothing is deleted automatically. The account row is kept, anonymised, so ledger, invoice and audit rows still point at it.
CREATE TABLE deletion_requests (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES account(id),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'anonymised')),
  requested_at TEXT NOT NULL,
  handled_at TEXT,
  handled_by TEXT,
  CHECK ((status = 'open') = (handled_at IS NULL))
);
CREATE UNIQUE INDEX deletion_requests_one_open ON deletion_requests(account_id) WHERE status = 'open';

-- deletion_request_events: every request and status change, with who and when (also for a player with no registration, so not only plan_events).
CREATE TABLE deletion_request_events (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES deletion_requests(id),
  at TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('requested', 'anonymised')),
  actor_account_id TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX deletion_request_events_request ON deletion_request_events(request_id);
