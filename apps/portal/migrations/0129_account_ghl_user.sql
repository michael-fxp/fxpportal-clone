-- Issue #724: the GHL user of a Highlight Editor, saved by an admin on the user page and used as Owner (assignedTo) when the editor is assigned a video. Add-only.
-- One GHL user belongs to at most one account.
ALTER TABLE account ADD COLUMN ghl_user_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_account_ghl_user_id ON account(ghl_user_id) WHERE ghl_user_id IS NOT NULL;
