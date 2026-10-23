-- Player Approver flag (plan 0023). It replaces PLAYER_APPROVER_EMAILS: only an active admin can hold it, and it is cleared when the account stops being an active admin.
ALTER TABLE account ADD COLUMN is_player_approver INTEGER NOT NULL DEFAULT 0 CHECK (is_player_approver IN (0,1));
