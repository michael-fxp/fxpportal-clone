import { LEVEL_EDIT_KEY, NOTHING_CHANGED, applyEdit, changedLabels, checkEdit, editSpecs } from "@/lib/player-edit";
import { RANGE_ORDER_PROBLEM, levelRange, levelTier, rangeLabel, tierChoiceOk } from "@/lib/levels";
import type { LevelRange } from "@/lib/levels";
import type { EditSpec, GhlContactUpdate } from "@/lib/player-edit";
import type { PlayerChange } from "@/lib/player-detail";
import { contactRow, importContact } from "@/lib/player-import";
import { levelPositionFields, levelPositionsOf, unchangedFrom, withLevelPositions } from "@/lib/level-positions";
import { mapPlayer, matchFieldDefs } from "@/lib/players";
import { GhlError, getPlayerContact, updatePlayerContact } from "./ghl";
import type { GhlConfig } from "./ghl";
import { contactAnonymisedSql } from "./anonymised-contact";
import { COPY_JSON_LIMIT, WRITE_TRIES, copyWriteStatement, playerProfile, profileToSave, rangeText, whileRowIs } from "./ghl-copy";
import type { CopyWrite, PlayerProfile, RowGuard } from "./ghl-copy";
import { rangeInUse, saveRangeStatement, savedLevelRange } from "./player-level";
import { contactPlanTier } from "./player-list-extras";
import { CONTACT_ID } from "./own-contact";

/**
 * The Edit player modal and the player's change history (Player Detail, admin). A save writes the changed fields to the player's GHL contact (as the approval does,
 * so GHL stays the source the sync copies from), then the D1 copy and one `player.edited` audit row in one batch. Under GHL_READ_ONLY (staging) the GHL write is
 * skipped and logged, so only the copy changes there until the next sync or Sync with GHL.
 */

/** No condition: a save of a player with no D1 row has only its history to write. */
const ALWAYS: RowGuard = { sql: "1", binds: [] };
/** An audit row for a player (audit_events is keyed by account, so the admin is actor and affected account, and the contact goes in the metadata, as player-workflow.ts does). */
export const changeStatement = (database: D1Database, actorId: string, contactId: string, action: "player.edited" | "player.synced", now: string, fields: readonly string[] = [], guard: RowGuard = ALWAYS) =>
  database.prepare(`INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json, created_at) SELECT ?, ?, ?, ?, ?, ? WHERE ${guard.sql}`)
    .bind(crypto.randomUUID(), actorId, action, actorId, JSON.stringify({ contactId, ...(action === "player.edited" ? { fields } : {}) }), now, ...guard.binds);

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

/**
 * Why a save was refused, so a caller reads it from the code and never from the text. `changed_in_ghl`: the CV Link in GHL is not the copy's (issue #652). `read_only`: GHL is
 * read-only and D1 has no row to hold the change (issue #844). `anonymised`: the player was anonymised (issue #844, review 5). `unfinished`: GHL took the level save but D1 did not.
 */
export type EditErrorCode = "not_found" | "invalid" | "nothing_changed" | "no_field" | "changed_in_ghl" | "read_only" | "anonymised" | "unfinished";
export class EditError extends Error { constructor(message: string, readonly status: number, readonly code: EditErrorCode, readonly errors: Record<string, string> = {}) { super(message); } }

/** A save worked out and checked, nothing written yet: what GHL gets, and the labels of the changed fields. */
type SavedProfile = Pick<PlayerProfile, "player" | "contact" | "fields">;
type PreparedEdit = { update: GhlContactUpdate; fields: string[]; changed: { spec: EditSpec; value: string }[] };

/**
 * Checks a save against the player's current form (`pick` names the form fields it is checked against and the changes: `{ "<field key>": "value" }`). 404 for no such player, 400 with
 * per-field errors for a bad value or an unknown key, 400 when nothing changed. A contact too large to copy is a `GhlError` 413. Reads only.
 */
async function prepareEdit(config: GhlConfig, database: D1Database, contactId: string, pick: (specs: readonly EditSpec[]) => { specs: readonly EditSpec[]; changes: unknown }): Promise<PreparedEdit> {
  const profile = await profileOf(config, database, contactId);
  await refuseAnonymised(database, contactId, profile, ANONYMISED_EDIT);
  const { specs, changes } = pick(editSpecs(profile.contact, profile.fields)), checked = checkEdit(specs, changes);
  if (!checked.ok) throw new EditError(checked.error, 400, checked.error === NOTHING_CHANGED ? "nothing_changed" : "invalid", checked.errors);
  // The copy is worked out before GHL too, so a contact too large to copy is refused (413) before GHL changes.
  copiesOf(profile, checked.changed);
  return { update: applyEdit(profile.contact, checked.changed).update, fields: changedLabels(checked.changed), changed: checked.changed };
}
/** The player as a save reads them: the D1 copy, else GHL live. 404 for no such player. */
async function profileOf(config: GhlConfig, database: D1Database, contactId: string): Promise<PlayerProfile> {
  if (!CONTACT_ID.test(contactId)) throw new EditError("Player not found.", 404, "not_found");
  const profile = await playerProfile(config, database, contactId);
  if (!profile) throw new EditError("Player not found.", 404, "not_found");
  return profile;
}
/** An anonymised player is a 409 `anonymised` before anything is written, in GHL too. */
async function refuseAnonymised(database: D1Database, contactId: string, profile: PlayerProfile, message: string) {
  if (await database.prepare(`SELECT 1 WHERE ${contactAnonymisedSql("?1", "?2")}`).bind(contactId, profile.player.email.toLowerCase()).first()) throw new EditError(message, 409, "anonymised");
}
const ANONYMISED_EDIT = "This player was anonymised, so their details cannot be changed.";
/**
 * The D1 copies of a player with changes applied, as an import writes them. Issue #876: the level and the positions stay what the Players list shows (`profile.player`) unless the
 * changes set them, whatever GHL's field list has a field for. A contact too large to copy is a `GhlError` 413.
 */
function copiesOf(profile: SavedProfile, changed: PreparedEdit["changed"]): Pick<CopyWrite, "id" | "list" | "contact"> & ReturnType<typeof contactRow> {
  const { contact } = applyEdit(profile.contact, changed), defs = matchFieldDefs(profile.fields), imported = importContact(contact, defs, profile.fields);
  const was = levelPositionsOf(mapPlayer(profile.contact, defs)), now = levelPositionsOf(mapPlayer(contact, defs));
  const list = withLevelPositions(JSON.parse(imported.listJson) as object, unchangedFrom(levelPositionsOf(profile.player), was, now));
  const copies = { ...contactRow(imported), list: JSON.stringify(list), contact: imported.copy };
  if (new TextEncoder().encode(JSON.stringify([copies])).length > COPY_JSON_LIMIT) throw new GhlError("This player's GHL contact is too large to copy.", 413);
  return copies;
}
/** Whether a save sets the level or a position. Only then is it as new as a GHL read of them (`CopyWrite.version`). */
function setsLevelOrPositions(profile: SavedProfile, changed: PreparedEdit["changed"]): boolean {
  const ids = levelPositionFields(matchFieldDefs(profile.fields));
  return changed.some(({ spec }) => "id" in spec.write && [spec.write.id, ...spec.write.clear].some(id => ids.includes(id)));
}

/**
 * The D1 half of a save, after GHL took the change: the copies with the changes applied and what goes with them (`records`: the history row, the level range), in one batch. The
 * player is read again for it, so what a sync or another save wrote meanwhile stays, and the write is a compare-and-set (`copyWriteStatement`), worked out again when the row changed
 * since. A 503 `unfinished` when it never landed: saving again is safe. A player anonymised meanwhile is a 409 `anonymised`. A level save gives its `range`, and leaves the names and
 * email. Only a player with a D1 row has a copy to update; one read live
 * keeps being read live.
 */
async function saveCopies(config: GhlConfig, database: D1Database, contactId: string, changed: PreparedEdit["changed"], { range }: { range?: LevelRange }, records: (now: string, guard: RowGuard) => D1PreparedStatement[]): Promise<void> {
  for (let tries = 0; tries < WRITE_TRIES; tries++) {
    const read = await profileToSave(config, database, contactId);
    if (read === "no_row") { await database.batch(records(new Date().toISOString(), ALWAYS)); return; }
    if (read === "anonymised") throw new EditError(ANONYMISED_EDIT, 409, "anonymised");
    if (read === "missing") throw new EditError("Player not found.", 404, "not_found");
    if (read === "newer") continue;
    const { id, first, last, email, list, contact } = copiesOf(read, changed), now = new Date().toISOString();
    // The range row lands just before the copies, so for them it is the range that is there.
    const seen = range ? { ...read.seen, range: rangeText(range) } : read.seen;
    const write: CopyWrite = { id, list, contact, ...(range ? {} : { first, last, email }), seen, fieldsReadAt: read.fieldsReadAt, version: setsLevelOrPositions(read, changed) ? now : read.version };
    const results = await database.batch([...records(now, whileRowIs(contactId, read.seen, read.fieldsReadAt)), copyWriteStatement(database, JSON.stringify([write]), now)]);
    if (results.at(-1)!.results.length) return;
  }
  console.error(JSON.stringify({ event: "player_save_unfinished_after_ghl" }));
  throw new EditError(UNFINISHED_EDIT, 503, "unfinished");
}
const UNFINISHED_EDIT = "GHL took the change, but the portal did not finish saving it. Press Save again.";
const recordEdit = (config: GhlConfig, database: D1Database, actor: { id: string }, contactId: string, edit: PreparedEdit) =>
  saveCopies(config, database, contactId, edit.changed, {}, (now, guard) => [changeStatement(database, actor.id, contactId, "player.edited", now, edit.fields, guard)]);

/**
 * The Edit player modal's save (`{ "<field key>": "value" }`) against the player's whole form: GHL first, then the copy. A GHL failure throws `GhlError` before D1 is written.
 * Answers the labels of the saved fields.
 */
export async function savePlayerEdit(config: GhlConfig, database: D1Database, actor: { id: string }, contactId: string, changes: unknown): Promise<{ fields: string[] }> {
  const edit = await prepareEdit(config, database, contactId, specs => ({ specs, changes }));
  await updatePlayerContact(config, contactId, edit.update);
  await recordEdit(config, database, actor, contactId, edit);
  return { fields: edit.fields };
}

/**
 * Issue #844: the level save of Set level, Edit player and the Shortlist card (`{ from, to }`, PUT /api/players/<id>/level). From must be at or below To (400 otherwise).
 * Idempotent: every save writes To to the Application Playing Level in GHL, whatever level the player shows now (that can come from the free-text Level field or a GHL text
 * range), so saving the same range again succeeds and leaves the same state. A GHL failure throws `GhlError` and nothing is written (AC 12). Then the player is read again and
 * one D1 batch writes the copy of that read with To applied (as an Edit player save writes it, so a sync or an edit that landed while GHL answered stays, but never the names
 * and email, which Sync now may have changed since the copy), the `player.edited` row naming both ends, and the range row. College or academy may stay an end only where the
 * range in use already has it. Before anything is written: an anonymised player (`contactAnonymisedSql`) is a 409 `anonymised`, and under GHL_READ_ONLY (staging) a player
 * with no D1 row is a 409 `read_only` (the save would have nowhere to land). A failure after GHL took the level is a 503 `unfinished` asking to save again (the save is idempotent).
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
  await refuseAnonymised(database, contactId, profile, ANONYMISED);
  if (config.readOnly && !(await database.prepare("SELECT 1 AS found FROM player_contacts WHERE contact_id = ?").bind(contactId).first())) throw new EditError(READ_ONLY_NO_ROW, 409, "read_only");
  // The copy is worked out before GHL too, so a contact too large to copy is refused (413) before GHL changes.
  const changed = [{ spec, value: range.to }];
  copiesOf(profile, changed);
  await updatePlayerContact(config, contactId, applyEdit(profile.contact, changed).update);
  const level = rangeLabel(range);
  try {
    await saveCopies(config, database, contactId, changed, { range }, (now, guard) => [
      changeStatement(database, actor.id, contactId, "player.edited", now, [`Level set to ${level}`], guard),
      saveRangeStatement(database, contactId, range, actor.id, now, guard),
    ]);
  } catch (error) {
    if (config.readOnly || (error instanceof EditError && error.code === "anonymised")) throw error;
    console.error(JSON.stringify({ event: "player_level_unfinished_after_ghl" }));
    throw new EditError(UNFINISHED, 503, "unfinished");
  }
  return { level };
}
const PICK_LEVELS = "Pick a From and a To level from the list.";
const ANONYMISED = "This player was anonymised, so their level cannot be changed.";
const UNFINISHED = "GHL took the new level, but the portal did not finish saving it. Press Save again.";
const READ_ONLY_NO_ROW = "GHL is read-only here and this player has no portal copy yet, so the level was not saved. Add them with Import by email (Players › Import from GHL) first.";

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
  if (liveLink === link) { await recordEdit(config, database, actor, contactId, edit); return "switched"; }
  if (liveLink !== from) throw new EditError("The CV Link was changed in GHL since the last sync.", 409, "changed_in_ghl");
  await audit.record(from);
  try { await updatePlayerContact(config, contactId, edit.update); }
  catch (error) {
    if (error instanceof GhlError && error.upstream !== undefined && error.upstream < 500) await audit.forget().catch(() => undefined);
    throw error;
  }
  await recordEdit(config, database, actor, contactId, edit);
  return "switched";
}
