import { NOTHING_CHANGED, applyEdit, changedLabels, checkEdit, editSpecs } from "@/lib/player-edit";
import type { EditSpec } from "@/lib/player-edit";
import type { PlayerChange } from "@/lib/player-detail";
import { contactRow, importContact } from "@/lib/player-import";
import { matchFieldDefs } from "@/lib/players";
import { CV_LINK_LABEL } from "@/lib/player-sections";
import { GhlError, updatePlayerContact } from "./ghl";
import type { GhlConfig } from "./ghl";
import { COPY_JSON_LIMIT, playerProfile, refreshStatement } from "./ghl-copy";
import { CONTACT_ID } from "./own-contact";

/**
 * The Edit player modal and the player's change history (Player Detail, admin). A save writes the changed fields to the player's GHL contact (as the approval does,
 * so GHL stays the source the sync copies from), then the D1 copy and one `player.edited` audit row in one batch. Under GHL_READ_ONLY (staging) the GHL write is
 * skipped and logged, so only the copy changes there until the next sync or Sync with GHL.
 */

/** An audit row for a player (audit_events is keyed by account, so the admin is actor and affected account, and the contact goes in the metadata, as player-workflow.ts does). */
export const changeStatement = (database: D1Database, actorId: string, contactId: string, action: "player.edited" | "player.synced", now: string, fields: readonly string[] = []) =>
  database.prepare("INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), actorId, action, actorId, JSON.stringify({ contactId, ...(action === "player.edited" ? { fields } : {}) }), now);

/** The player's edits and syncs, newest first, with the actor's name (or email). */
export async function playerChanges(database: D1Database, contactId: string): Promise<PlayerChange[]> {
  // Issue #356: Manager changes too, with the new manager's current name (or email).
  const { results } = await database.prepare(`SELECT e.id, e.action, e.metadata_json, e.created_at, a.name AS actor_name, a.email AS actor_email, COALESCE(NULLIF(trim(m.name), ''), m.email) AS manager_name
      FROM audit_events e LEFT JOIN account a ON a.id = e.actor_user_id LEFT JOIN account m ON m.id = json_extract(e.metadata_json, '$.to')
      WHERE e.action IN ('player.edited', 'player.synced', 'player.manager_set') AND json_valid(e.metadata_json) AND json_extract(e.metadata_json, '$.contactId') = ? ORDER BY e.created_at DESC, e.rowid DESC`)
    .bind(contactId).all<{ id: string; action: string; metadata_json: string; created_at: string; actor_name: string | null; actor_email: string | null; manager_name: string | null }>();
  return results.map(row => {
    const meta = JSON.parse(row.metadata_json) as { fields?: unknown; to?: unknown }, fields = meta.fields;
    const action = row.action === "player.synced" ? "synced" : row.action === "player.manager_set" ? "manager" : "edited";
    return { id: row.id, at: row.created_at.includes("T") ? row.created_at : `${row.created_at.replace(" ", "T")}Z`, action,
      actorName: row.actor_name?.trim() || row.actor_email || null, fields: Array.isArray(fields) ? fields.map(String) : [],
      ...(action === "manager" ? { manager: meta.to ? row.manager_name || "another account" : null } : {}) };
  });
}

export class EditError extends Error { constructor(message: string, readonly status: number, readonly errors: Record<string, string> = {}) { super(message); } }

/** A detail a save replaced, with the value it had: what an extra audit row records (issue #652). */
export type ReplacedValue = { key: string; label: string; value: string };

/**
 * The one save: `changesFor` names the changes (`{ "<field key>": "value" }`) against the player's current form. 404 for no such player, 400 with per-field errors for a bad value or an
 * unknown key, 400 when nothing changed. A GHL failure throws `GhlError` before D1 is written. `extra` adds statements (with the values the save replaced) to the D1 batch.
 * Answers the labels of the saved fields.
 */
async function commitEdit(config: GhlConfig, database: D1Database, actor: { id: string }, contactId: string, changesFor: (specs: readonly EditSpec[]) => unknown,
  extra: (replaced: readonly ReplacedValue[], now: string) => D1PreparedStatement[] = () => []): Promise<{ fields: string[] }> {
  if (!CONTACT_ID.test(contactId)) throw new EditError("Player not found.", 404);
  const profile = await playerProfile(config, database, contactId);
  if (!profile) throw new EditError("Player not found.", 404);
  const specs = editSpecs(profile.contact, profile.fields), checked = checkEdit(specs, changesFor(specs));
  if (!checked.ok) throw new EditError(checked.error, 400, checked.errors);
  const { update, contact } = applyEdit(profile.contact, checked.changed), fields = changedLabels(checked.changed), now = new Date().toISOString();
  const imported = importContact(contact, matchFieldDefs(profile.fields), profile.fields);
  const json = JSON.stringify([{ ...contactRow(imported), contact: imported.copy }]);
  if (new TextEncoder().encode(json).length > COPY_JSON_LIMIT) throw new GhlError("This player's GHL contact is too large to copy.", 413);
  const replaced = checked.changed.map(({ spec }) => ({ key: spec.key, label: spec.label, value: spec.value }));
  await updatePlayerContact(config, contactId, update);
  // Only a player with a D1 row has a copy to update; one read live keeps being read live and shows the change from GHL.
  await database.batch([refreshStatement(database, json, now), changeStatement(database, actor.id, contactId, "player.edited", now, fields), ...extra(replaced, now)]);
  return { fields };
}

/** The Edit player modal's save (`{ "<field key>": "value" }`); see `commitEdit`. */
export async function savePlayerEdit(config: GhlConfig, database: D1Database, actor: { id: string }, contactId: string, changes: unknown): Promise<{ fields: string[] }> {
  return commitEdit(config, database, actor, contactId, () => changes);
}

/**
 * Issue #652: sets one player's CV Link through the Edit player save (GHL first, then the copy and the `player.edited` row), with `audit` (given the link it replaced) in the same D1 batch.
 * "unchanged" when the player's CV Link already is `link` (nothing is written). 404 `EditError` for no such player; a location with no CV Link field is a 409 `EditError`.
 */
export async function saveCvLink(config: GhlConfig, database: D1Database, actor: { id: string }, contactId: string, link: string,
  audit: (from: string, now: string) => D1PreparedStatement): Promise<"switched" | "unchanged"> {
  const changesFor = (specs: readonly EditSpec[]) => {
    const spec = specs.find(entry => entry.label === CV_LINK_LABEL);
    if (!spec) throw new EditError("GHL has no CV Link field.", 409);
    return { [spec.key]: link };
  };
  try { await commitEdit(config, database, actor, contactId, changesFor, (replaced, now) => [audit(replaced.find(entry => entry.label === CV_LINK_LABEL)?.value ?? "", now)]); }
  catch (error) { if (error instanceof EditError && error.status === 400 && error.message === NOTHING_CHANGED) return "unchanged"; throw error; }
  return "switched";
}
