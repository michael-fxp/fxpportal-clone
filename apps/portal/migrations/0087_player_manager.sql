-- Issue #356: a player's Manager on the Players table. Add-only: one nullable column on `player_contacts` and its index. No row is rewritten and nothing is dropped,
-- so every existing player keeps its values with `manager_account_id = NULL` (no manager). The value is an `account.id` of an active admin or staff account, checked by
-- `PUT /api/players/[id]/manager` (admins only). A registration not approved yet has no `player_contacts` row, so it cannot have a manager until approval.
ALTER TABLE player_contacts ADD COLUMN manager_account_id TEXT;
CREATE INDEX idx_player_contacts_manager ON player_contacts(manager_account_id);
