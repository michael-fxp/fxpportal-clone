-- The GHL contact a player login was created for, when no onboarding submission links them (staging-provisioned logins, PR #75).
-- resolveOwnContact reads the submission link first and falls back to this table; the contact's email must still match the account's.
-- One login per contact (the provisioning endpoint already refuses a second account for the same email).
CREATE TABLE player_account_contacts (
  account_id TEXT PRIMARY KEY REFERENCES account(id),
  contact_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_by TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_player_account_contacts_contact ON player_account_contacts(contact_id);
-- Backfill the logins already provisioned: the audit event holds the contact id. Idempotent; only player accounts that still exist; oldest event wins.
INSERT OR IGNORE INTO player_account_contacts (account_id, contact_id, created_at, created_by)
SELECT e.affected_user_id, json_extract(e.metadata_json, '$.contactId'), e.created_at, e.actor_user_id
FROM audit_events e JOIN account a ON a.id = e.affected_user_id AND a.role = 'player'
WHERE e.action = 'staging.player_credentials_created' AND json_valid(e.metadata_json) AND json_type(e.metadata_json, '$.contactId') = 'text'
ORDER BY e.created_at, e.rowid;
