/**
 * Issue #532 (decision 8): the "VSL only" mark on a player (`player_contacts.vsl_only`). The seed sets it on an Onboarding-tab row whose Status is "VSL only"; an admin
 * removes it when the player upgrades, with no re-import. Each removal writes one `player.vsl_only_removed` audit row naming the admin and the player.
 */
export class VslError extends Error { constructor(message: string, readonly status: number) { super(message); } }

/** Whether the player has the mark; null without a `player_contacts` row. */
export async function vslOnly(database: D1Database, contactId: string): Promise<boolean | null> {
  const row = await database.prepare("SELECT vsl_only FROM player_contacts WHERE contact_id = ?").bind(contactId).first<{ vsl_only: number }>();
  return row ? row.vsl_only === 1 : null;
}

/**
 * Removes the mark, in one batch: the update guarded on the mark being set, and the audit row only when that update changed the row (so a double click or a race
 * writes one audit row). 404 for no such player. `changed` false when the mark was already gone.
 */
export async function removeVslOnly(database: D1Database, contactId: string, adminId: string): Promise<{ changed: boolean }> {
  if ((await vslOnly(database, contactId)) === null) throw new VslError("No such player.", 404);
  const now = new Date().toISOString(), writeId = crypto.randomUUID();
  const [update] = await database.batch([
    database.prepare("UPDATE player_contacts SET vsl_only = 0, last_write_id = ?, updated_at = ? WHERE contact_id = ? AND vsl_only = 1").bind(writeId, now, contactId),
    // audit_events is keyed by account; a player is not one, so the admin is both actor and affected account (as player-workflow.ts does).
    database.prepare(`INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json, created_at) SELECT ?, ?, 'player.vsl_only_removed', ?, ?, ?
      WHERE EXISTS (SELECT 1 FROM player_contacts WHERE contact_id = ? AND last_write_id = ?)`)
      .bind(crypto.randomUUID(), adminId, adminId, JSON.stringify({ contactId, from: "vsl_only", to: "none" }), now, contactId, writeId),
  ]);
  return { changed: (update.meta.changes ?? 0) > 0 };
}
