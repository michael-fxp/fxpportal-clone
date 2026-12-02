import type { PlayerManager } from "@/lib/players";

/**
 * Issue #356: a player's Manager (`player_contacts.manager_account_id`, migration 0087). A manager is an active account with role admin or staff. Only admins set it
 * (`PUT /api/players/[id]/manager`); each change writes one `player.manager_set` audit row (metadata `{ contactId, from, to }`) in the same batch as the update, which the
 * activity log shows as "Manager set to <name>" or "Manager cleared". A registration not approved yet has no `player_contacts` row and cannot have a manager.
 */
export class ManagerError extends Error { constructor(message: string, readonly status: number) { super(message); } }

/** The accounts that may be a manager: active admins and staff, by name. Also the Manager filter's list (after None and Me). */
export async function assignableManagers(database: D1Database): Promise<PlayerManager[]> {
  const { results } = await database.prepare("SELECT id, name, email FROM account WHERE status = 'active' AND role IN ('admin', 'staff') ORDER BY lower(name), id")
    .all<{ id: string; name: string | null; email: string }>();
  return results.map(row => ({ id: row.id, name: row.name?.trim() || row.email }));
}

/** Sets (or clears, with null) the player's manager. 404 for no such player, 409 for a registration, 400 for an account that may not manage. No change writes nothing. */
export async function setPlayerManager(database: D1Database, actorId: string, contactId: string, managerAccountId: string | null, now = new Date().toISOString()): Promise<{ manager: PlayerManager | null; changed: boolean }> {
  const row = await database.prepare("SELECT manager_account_id FROM player_contacts WHERE contact_id = ?").bind(contactId).first<{ manager_account_id: string | null }>();
  if (!row) {
    const registration = await database.prepare("SELECT 1 AS found FROM onboarding_submissions WHERE id = ?").bind(contactId).first<{ found: number }>();
    throw registration ? new ManagerError("Set a manager after approval.", 409) : new ManagerError("Player not found.", 404);
  }
  let manager: PlayerManager | null = null;
  if (managerAccountId) {
    const account = await database.prepare("SELECT id, name, email FROM account WHERE id = ? AND status = 'active' AND role IN ('admin', 'staff')").bind(managerAccountId)
      .first<{ id: string; name: string | null; email: string }>();
    if (!account) throw new ManagerError("Choose an active admin or staff account as the manager.", 400);
    manager = { id: account.id, name: account.name?.trim() || account.email };
  }
  const from = row.manager_account_id, to = manager?.id ?? null;
  if (from === to) return { manager, changed: false };
  await database.batch([
    database.prepare("UPDATE player_contacts SET manager_account_id = ?, updated_at = ? WHERE contact_id = ?").bind(to, now, contactId),
    // audit_events is keyed by account, so the admin is actor and affected account and the contact goes in the metadata (as player-edit.ts does).
    database.prepare("INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json, created_at) VALUES (?, ?, 'player.manager_set', ?, ?, ?)")
      .bind(crypto.randomUUID(), actorId, actorId, JSON.stringify({ contactId, from, to }), now),
  ]);
  return { manager, changed: true };
}

/** The player page's Manager: `{ manager }` for a player in `player_contacts` (manager null for none), or null when there is no such row (no Manager control then). */
export async function playerManager(database: D1Database, contactId: string): Promise<{ manager: PlayerManager | null } | null> {
  const row = await database.prepare(`SELECT c.manager_account_id AS id, COALESCE(NULLIF(trim(m.name), ''), m.email) AS name FROM player_contacts c LEFT JOIN account m ON m.id = c.manager_account_id
    WHERE c.contact_id = ?`).bind(contactId).first<{ id: string | null; name: string | null }>();
  if (!row) return null;
  return { manager: row.id ? { id: row.id, name: row.name || row.id } : null };
}
