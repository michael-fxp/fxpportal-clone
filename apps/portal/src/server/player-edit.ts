import { LEVEL_EDIT_KEY, NOTHING_CHANGED, applyEdit, changedLabels, checkEdit, editSpecs } from "@/lib/player-edit";
import { RANGE_ORDER_PROBLEM, levelRange, levelTier, rangeLabel, tierChoiceOk } from "@/lib/levels";
import type { EditSpec, GhlContactUpdate } from "@/lib/player-edit";
import type { PlayerChange } from "@/lib/player-detail";
import { contactRow, importContact } from "@/lib/player-import";
import { matchFieldDefs } from "@/lib/players";
import type { GhlContact, GhlField, Player } from "@/lib/players";
import type { ContactCopy } from "@/lib/ghl-contact";
import { GhlError, getPlayerContact, updatePlayerContact } from "./ghl";
import type { GhlConfig } from "./ghl";
import { COPY_JSON_LIMIT, playerProfile, refreshStatement } from "./ghl-copy";
import type { PlayerProfile } from "./ghl-copy";
import { rangeInUse, saveRangeStatement, savedLevelRange } from "./player-level";
import { contactPlanTier } from "./player-list-extras";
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

/** Why a save was refused, so a caller reads it from the code and never from the text. `changed_in_ghl`: the CV Link in GHL is not the copy's (issue #652). `read_only`: GHL is read-only and D1 has no row to hold the change (issue #844). */
export type EditErrorCode = "not_found" | "invalid" | "nothing_changed" | "no_field" | "changed_in_ghl" | "read_only";
export class EditError extends Error { constructor(message: string, readonly status: number, readonly code: EditErrorCode, readonly errors: Record<string, string> = {}) { super(message); } }

/** A save worked out and checked, nothing written yet: what GHL gets, the new copy, and the labels of the changed fields. */
type PreparedEdit = { update: GhlContactUpdate; json: string; fields: string[]; changed: { spec: EditSpec; value: string }[] };

/**
 * Checks a save against the player's current form (`pick` names the form fields it is checked against and the changes: `{ "<field key>": "value" }`). 404 for no such player, 400 with
 * per-field errors for a bad value or an unknown key, 400 when nothing changed. A contact too large to copy is a `GhlError` 413. Reads only.
 */
async function prepareEdit(config: GhlConfig, database: D1Database, contactId: string, pick: (specs: readonly EditSpec[]) => { specs: readonly EditSpec[]; changes: unknown }): Promise<PreparedEdit> {
  const profile = await profileOf(config, database, contactId);
  const { specs, changes } = pick(editSpecs(profile.contact, profile.fields)), checked = checkEdit(specs, changes);
  if (!checked.ok) throw new EditError(checked.error, 400, checked.error === NOTHING_CHANGED ? "nothing_changed" : "invalid", checked.errors);
  const { update, contact } = applyEdit(profile.contact, checked.changed);
  return { update, json: copyJson(contact, profile.fields), fields: changedLabels(checked.changed), changed: checked.changed };
}
/** The player as a save reads them: the D1 copy, else GHL live. 404 for no such player. */
async function profileOf(config: GhlConfig, database: D1Database, contactId: string): Promise<PlayerProfile> {
  if (!CONTACT_ID.test(contactId)) throw new EditError("Player not found.", 404, "not_found");
  const profile = await playerProfile(config, database, contactId);
  if (!profile) throw new EditError("Player not found.", 404, "not_found");
  return profile;
}
/** The D1 copy of a contact, as an import writes it. A contact too large to copy is a `GhlError` 413. */
function copyJson(contact: GhlContact, fields: readonly GhlField[]): string {
  const imported = importContact(contact, matchFieldDefs(fields), fields);
  const json = JSON.stringify([{ ...contactRow(imported), contact: imported.copy }]);
  if (new TextEncoder().encode(json).length > COPY_JSON_LIMIT) throw new GhlError("This player's GHL contact is too large to copy.", 413);
  return json;
}

/** The D1 half of a save: the copy and the `player.edited` row in one batch, after GHL took the change. Only a player with a D1 row has a copy to update; one read live keeps being read live. */
const recordEdit = (database: D1Database, actor: { id: string }, contactId: string, edit: PreparedEdit) => {
  const now = new Date().toISOString();
  return database.batch([refreshStatement(database, edit.json, now), changeStatement(database, actor.id, contactId, "player.edited", now, edit.fields)]);
};

/**
 * The Edit player modal's save (`{ "<field key>": "value" }`) against the player's whole form: GHL first, then the copy. A GHL failure throws `GhlError` before D1 is written.
 * Answers the labels of the saved fields.
 */
export async function savePlayerEdit(config: GhlConfig, database: D1Database, actor: { id: string }, contactId: string, changes: unknown): Promise<{ fields: string[] }> {
  const edit = await prepareEdit(config, database, contactId, specs => ({ specs, changes }));
  await updatePlayerContact(config, contactId, edit.update);
  await recordEdit(database, actor, contactId, edit);
  return { fields: edit.fields };
}

/**
 * Issue #844: the level save of Set level, Edit player and the Shortlist card (`{ from, to }`, PUT /api/players/<id>/level). From must be at or below To (400 otherwise).
 * Idempotent: every save writes To to the Application Playing Level in GHL, whatever level the player shows now (that can come from the free-text Level field or a GHL text
 * range), so saving the same range again succeeds and leaves the same state. A GHL failure throws `GhlError` and nothing is written (AC 12). Then one D1 batch: only the
 * level patched into the D1 row as it is then (`levelStatement`), the `player.edited` row naming both ends, and the range row. College or academy may stay an end only where
 * the range in use already has it. Under GHL_READ_ONLY (staging) a player with no D1 row is a 409 `read_only` before anything is written: the save would have nowhere to land.
 */
export async function savePlayerLevel(config: GhlConfig, database: D1Database, actor: { id: string }, contactId: string, body: unknown): Promise<{ level: string }> {
  const sent = (body && typeof body === "object" ? body : {}) as { from?: unknown; to?: unknown };
  const from = typeof sent.from === "string" ? levelTier(sent.from) : null, to = typeof sent.to === "string" ? levelTier(sent.to) : null;
  if (!from || !to) throw new EditError(PICK_LEVELS, 400, "invalid");
  const range = levelRange(from, to);
  if (!range) throw new EditError(RANGE_ORDER_PROBLEM, 400, "invalid");
  const profile = await profileOf(config, database, contactId);
  const spec = editSpecs(profile.contact, profile.fields).find(entry => entry.key === LEVEL_EDIT_KEY);
  if (!spec) throw new EditError("GHL has no Application Playing Level field.", 409, "no_field");
  const [plan, saved] = await Promise.all([contactPlanTier(database, contactId), savedLevelRange(database, contactId)]);
  const current = rangeInUse(profile.player, plan, saved), kept = new Set([current?.from, current?.to]);
  if ([range.from, range.to].some(end => !tierChoiceOk(end, kept.has(end) ? end : null))) throw new EditError(PICK_LEVELS, 400, "invalid");
  if (config.readOnly && !(await database.prepare("SELECT 1 AS found FROM player_contacts WHERE contact_id = ?").bind(contactId).first())) throw new EditError(READ_ONLY_NO_ROW, 409, "read_only");
  const { update, contact } = applyEdit(profile.contact, [{ spec, value: range.to }]), json = copyJson(contact, profile.fields);
  await updatePlayerContact(config, contactId, update);
  const now = new Date().toISOString(), level = rangeLabel(range);
  await database.batch([
    levelStatement(database, contactId, json, update.customFields, profile.fields, now),
    changeStatement(database, actor.id, contactId, "player.edited", now, [`Level set to ${level}`]),
    saveRangeStatement(database, contactId, range, actor.id, now),
  ]);
  return { level };
}
const PICK_LEVELS = "Pick a From and a To level from the list.";
const READ_ONLY_NO_ROW = "GHL is read-only here and this player has no portal copy yet, so the level was not saved. Run Sync now first.";

/**
 * The level of a save (`json`, one item as `copyJson` writes it) patched into the player's row as it is when the statement runs, never a whole copy read earlier, so a sync or
 * an edit that landed while GHL was written stays: `level` and `levelFrom` of `list_json`, and in `contact_json` only the custom fields GHL was sent (`written`). A row with no
 * copy yet takes the whole copy read live (there is no D1 copy to keep). Names, email and status are never touched.
 */
function levelStatement(database: D1Database, contactId: string, json: string, written: GhlContactUpdate["customFields"], fields: readonly GhlField[], now: string) {
  const [{ list, contact }] = JSON.parse(json) as [{ list: string; contact: ContactCopy }], { level, levelFrom } = JSON.parse(list) as Pick<Player, "level" | "levelFrom">;
  const keys = new Map(fields.map(field => [field.id, field.fieldKey || field.id]));
  const custom = Object.fromEntries((written ?? []).map(entry => [keys.get(entry.id) ?? entry.id, entry.field_value]));
  return database.prepare(`UPDATE player_contacts SET list_json = json_patch(json_remove(list_json, '$.levelFrom'), ?),
      contact_json = CASE WHEN contact_copied_at IS NULL THEN ? ELSE json_patch(contact_json, ?) END, contact_copied_at = ?, updated_at = ? WHERE contact_id = ?`)
    .bind(JSON.stringify({ level: level ?? "", ...(levelFrom ? { levelFrom } : {}) }), JSON.stringify(contact), JSON.stringify({ custom }), now, now, contactId);
}

/** The CV Link field of a form, found by its registry key (`cvUrl`) and never by its label. A location with no such field is a 409 `no_field`. */
const cvLinkSpec = (specs: readonly EditSpec[]): EditSpec => {
  const spec = specs.find(entry => "id" in entry.write && entry.write.registry === "cvUrl");
  if (!spec) throw new EditError("GHL has no CV Link field.", 409, "no_field");
  return spec;
};

/** How a caller keeps the old link of a switch: `record` stores it (given the link read live) before GHL is written, `forget` removes it again when GHL refused the write. */
export type CvLinkAudit = { record: (from: string) => Promise<unknown>; forget: () => Promise<unknown> };

/**
 * Issue #652: sets one player's CV Link: GHL first, then the copy and the `player.edited` row. Only the CV Link is checked and written, whatever else the player's saved details hold.
 * "unchanged" when the copy already holds `link` (nothing is written). The player is read live first: a CV Link that is not the copy's (someone changed it in GHL since the last sync)
 * is a 409 `changed_in_ghl` and nothing is written; the link read live is the old link `audit.record` keeps, written before GHL so a crash after the write never loses it. A contact GHL
 * does not have is a 404 `not_found`. `audit.forget` runs only when GHL answered that it refused the write (a 4xx); a write whose answer never came may have landed, so its row stays.
 */
export async function saveCvLink(config: GhlConfig, database: D1Database, actor: { id: string }, contactId: string, link: string, audit: CvLinkAudit): Promise<"switched" | "unchanged"> {
  let edit: PreparedEdit;
  try { edit = await prepareEdit(config, database, contactId, specs => { const spec = cvLinkSpec(specs); return { specs: [spec], changes: { [spec.key]: link } }; }); }
  catch (error) { if (error instanceof EditError && error.code === "nothing_changed") return "unchanged"; throw error; }
  const from = edit.changed[0].spec.value, live = await getPlayerContact(config, contactId);
  if (!live) throw new EditError("Player not found.", 404, "not_found");
  const liveLink = cvLinkSpec(editSpecs(live.contact, live.fields)).value;
  // A write that landed on an earlier press without an answer: its audit row is kept, so only the copy is brought up to date.
  if (liveLink === link) { await recordEdit(database, actor, contactId, edit); return "switched"; }
  if (liveLink !== from) throw new EditError("The CV Link was changed in GHL since the last sync.", 409, "changed_in_ghl");
  await audit.record(from);
  try { await updatePlayerContact(config, contactId, edit.update); }
  catch (error) {
    if (error instanceof GhlError && error.upstream !== undefined && error.upstream < 500) await audit.forget().catch(() => undefined);
    throw error;
  }
  await recordEdit(database, actor, contactId, edit);
  return "switched";
}
