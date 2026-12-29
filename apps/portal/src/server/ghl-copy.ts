import { chunkByBytes, fieldOfRow, fromCopy, parseCopy } from "@/lib/ghl-contact";
import type { ContactCopy, GhlFieldRow } from "@/lib/ghl-contact";
import { contactRow, importContact } from "@/lib/player-import";
import type { PlayerSnapshot } from "@/lib/player-import";
import { newContactStatusSql, newFlowContactSql } from "@/lib/player-stage";
import { asPlayersShow, levelPositionFields, levelPositionKeys, levelPositionsOf, mergeGhl, valuesOf, withLevelPositions } from "@/lib/level-positions";
import type { HeldProfile } from "@/lib/level-positions";
import { levelRange } from "@/lib/levels";
import type { LevelRange } from "@/lib/levels";
import { mapPlayerDetail, matchFieldDefs } from "@/lib/players";
import type { FieldDefs, GhlContact, GhlField, GhlPlayerDetail } from "@/lib/players";
import { contactAnonymisedSql } from "./anonymised-contact";
import { getFieldList, getPlayerContact, GhlError } from "./ghl";
import type { FieldList, GhlConfig, GhlRead } from "./ghl";

/**
 * The D1 copy of each player's GHL contact (plan 0084): the cached field list (`ghl_fields`), the copy's writes in byte-bounded chunks, and the profile read
 * that Player Detail and the player's own Home use (D1 first, GHL live only when there is no copy). Nothing here writes to GHL.
 */

/** The most one chunk's JSON may take (bytes): D1 takes at most 2 MB in one bound value. The same limit as the import apply (APPLY_JSON_LIMIT). */
export const COPY_JSON_LIMIT = 1_800_000;

/** `portal_settings`: when GHL was asked for the field list `ghl_fields` holds (issue #876). No row while no list was saved with its time. */
const LIST_TIME = "(SELECT value FROM portal_settings WHERE key = 'ghl_fields_read_at')";
/**
 * The statements that make `ghl_fields` the given list, unless D1 holds one that GHL was asked for later (`readAt`: when this one was): the time, an upsert of every field and a
 * delete of the rows GHL no longer returns, each only while the time is this list's. Empty when GHL returned no field, so a bad answer never empties the table.
 */
export function fieldStatements(database: D1Database, fields: readonly GhlField[], readAt: string, now: string): D1PreparedStatement[] {
  const rows = fields.filter(field => field.id).map(field => ({ id: field.id, key: field.fieldKey || field.id, name: field.name ?? "", type: field.dataType ?? "" }));
  if (!rows.length) return [];
  const json = JSON.stringify(rows);
  return [
    database.prepare(`INSERT INTO portal_settings (key, value, updated_at) VALUES ('ghl_fields_read_at', ?, ?)
      ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at WHERE excluded.value > portal_settings.value`).bind(readAt, now),
    database.prepare(`INSERT INTO ghl_fields (id, field_key, name, data_type, updated_at) SELECT ${field("id")}, ${field("key")}, ${field("name")}, ${field("type")}, ? FROM json_each(?) AS j WHERE ${LIST_TIME} = ?
      ON CONFLICT (id) DO UPDATE SET field_key = excluded.field_key, name = excluded.name, data_type = excluded.data_type, updated_at = excluded.updated_at`).bind(now, json, readAt),
    database.prepare(`DELETE FROM ghl_fields WHERE ${LIST_TIME} = ? AND id NOT IN (SELECT json_extract(value, '$.id') FROM json_each(?))`).bind(readAt, json),
  ];
}

/** Writes `ghl_fields` (one batch). */
export async function saveFields(database: D1Database, list: FieldList, now = new Date().toISOString()) {
  const statements = fieldStatements(database, list.fields, list.fieldsReadAt, now);
  if (statements.length) await database.batch(statements);
}
type StoredFieldRow = GhlFieldRow & { read_at: string | null };
const storedFieldsStatement = (database: D1Database) => database.prepare(`SELECT id, field_key, name, data_type, ${LIST_TIME} AS read_at FROM ghl_fields ORDER BY id`);
/** What GHL answered, with the field list D1 holds in place of its own when GHL was asked for that one later, or gave none now. A contact's values go by field id, so any list reads them. */
export async function withNewestFields<T extends FieldList>(database: D1Database, read: T): Promise<T> {
  const { results: rows } = await storedFieldsStatement(database).all<StoredFieldRow>(), readAt = rows[0]?.read_at ?? "";
  if (!rows.length || (read.fields.length && readAt <= read.fieldsReadAt)) return read;
  const fields = rows.map(fieldOfRow);
  return { ...read, fields, defs: storedDefs(fields), fieldsReadAt: readAt };
}

const field = (name: string) => `json_extract(j.value, '$.${name}')`;
/** The player was anonymised (Privacy): no writer of the copies touches the row again (`contactAnonymisedSql`, the one rule). `c`: the `player_contacts` table or alias. */
const anonymisedSql = (c: string) => contactAnonymisedSql(`${c}.contact_id`, `lower(${c}.email)`);
/** The saved level range as one text, null without one. */
const rangeSql = (c: string) => `(SELECT lr.level_from || '|' || lr.level_to FROM player_level_ranges lr WHERE lr.contact_id = ${c}.contact_id)`;
export const rangeText = (range: LevelRange) => `${range.from}|${range.to}`;
/**
 * What a write of a player's copies was decided on (issue #876). THE rule: a writer reads the row, works out its write, and every one of these is checked again inside the write
 * statement (`STILL`), so a write that waited lands on the same facts or does nothing, and is then worked out again.
 * - `readAt`: `ghl_read_at`, how new the level and positions are; it changes with each of their writes. While it is NULL (the seed, rows from before migration 0145) the time of the full
 *   copy, `copiedAt`, stands in (`versionOf`). A write of a whole copy also needs `copiedAt`, which each full copy changes.
 * - `newFlow`: whether the player is a new-flow one, whose level and positions follow other rules.
 * - `range`: the level range set in the portal.
 * Not anonymised is always a condition, and so is that D1 holds no newer field list than the one the write was worked out with (`CopyWrite.fieldsReadAt`).
 */
export type RowState = { readAt: string | null; copiedAt: string | null; newFlow: boolean; range: string | null };
const versionOf = (row: RowState) => row.readAt ?? row.copiedAt;
const ROW_STATE = `c.ghl_read_at, c.contact_copied_at, ${newFlowContactSql("c.contact_id")} AS new_flow, ${rangeSql("c")} AS level_range, ${anonymisedSql("c")} AS anonymised`;
type RowStateRow = { ghl_read_at: string | null; contact_copied_at: string | null; new_flow: number; level_range: string | null; anonymised: number };
const rowStateOf = (row: RowStateRow): RowState => ({ readAt: row.ghl_read_at, copiedAt: row.contact_copied_at, newFlow: row.new_flow === 1, range: row.level_range });
/** The row as it is now, null when D1 has no such player. */
export async function rowState(database: D1Database, contactId: string): Promise<{ row: RowState; anonymised: boolean } | null> {
  const row = await database.prepare(`SELECT ${ROW_STATE} FROM player_contacts c WHERE c.contact_id = ?`).bind(contactId).first<RowStateRow>();
  return row && { row: rowStateOf(row), anonymised: row.anonymised === 1 };
}
/** The condition of every write: the row is as it was read. `value` gives the SQL of each value, in this order. */
const still = (value: (name: "id" | "seen.readAt" | "seen.newFlow" | "seen.range" | "fieldsReadAt") => string) => `player_contacts.contact_id = ${value("id")} AND player_contacts.ghl_read_at IS ${value("seen.readAt")}
    AND ${newFlowContactSql("player_contacts.contact_id")} = ${value("seen.newFlow")} AND ${rangeSql("player_contacts")} IS ${value("seen.range")}
    AND coalesce(${LIST_TIME}, '') <= ${value("fieldsReadAt")} AND NOT ${anonymisedSql("player_contacts")}`;
const STILL = still(field), SAME_COPY = `player_contacts.contact_copied_at IS ${field("seen.copiedAt")}`;
/** The condition of the statements that go with the write of a whole copy (its history row, the level range), each placed BEFORE it in the batch: they land exactly when it does. */
export type RowGuard = { sql: string; binds: (string | number | null)[] };
export const whileRowIs = (contactId: string, seen: RowState, fieldsReadAt: string): RowGuard => ({
  sql: `EXISTS (SELECT 1 FROM player_contacts WHERE ${still(() => "?")} AND player_contacts.contact_copied_at IS ?)`,
  binds: [contactId, seen.readAt, Number(seen.newFlow), seen.range, fieldsReadAt, seen.copiedAt],
});

/** For a new row, which has nothing else to compare: D1 holds no newer field list than the one (bound) its copy was made with. */
export const NO_NEWER_FIELDS = `coalesce(${LIST_TIME}, '') <= ?`;

/** What D1 holds of a player when a GHL read arrives (`mergeGhl`), with the names, the email and the state of the row. */
export type HeldPlayer = HeldProfile & { row: RowState; anonymised: boolean; first: string; last: string; email: string; custom: Record<string, unknown> };
/** The keys a field can have in the contact copy: its GHL key, and its id from a time when GHL's field list did not have it (`toCopy`). */
const copyKeysOf = (id: string, fields: readonly GhlField[]) => [...new Set([fields.find(field => field.id === id)?.fieldKey || id, id])];

/** The players of a GHL read that D1 already has, by contact ID. Of the contact copy only the level and position fields are read. */
export async function heldPlayers(database: D1Database, contactIds: readonly string[], defs: FieldDefs, fields: readonly GhlField[]): Promise<Map<string, HeldPlayer>> {
  const ids = levelPositionFields(defs), keys = ids.flatMap(id => copyKeysOf(id, fields)).filter(key => !key.includes('"'));
  const { results } = await database.prepare(`SELECT c.contact_id, c.first_name, c.last_name, c.email, c.list_json, ${ROW_STATE}, r.level_from, r.level_to,
      CASE WHEN json_valid(c.contact_json) THEN (SELECT json_group_object(k.value, json_extract(c.contact_json, '$.custom."' || k.value || '"')) FROM json_each(?2) k) ELSE '{}' END AS custom
    FROM player_contacts c LEFT JOIN player_level_ranges r ON r.contact_id = c.contact_id WHERE c.contact_id IN (SELECT value FROM json_each(?1))`)
    .bind(JSON.stringify(contactIds), JSON.stringify(keys)).all<RowStateRow & { contact_id: string; first_name: string; last_name: string; email: string; list_json: string; level_from: string | null; level_to: string | null; custom: string }>();
  return new Map(results.map(row => {
    const custom = JSON.parse(row.custom) as Record<string, unknown>, valueOf = (id: string) => copyKeysOf(id, fields).map(key => custom[key]).find(value => value !== null && value !== undefined);
    return [row.contact_id, { newFlow: row.new_flow === 1, anonymised: row.anonymised === 1, range: levelRange(row.level_from, row.level_to), snapshot: snapshotOf(row.list_json), custom, row: rowStateOf(row),
      fields: new Map(ids.map(id => [id, valueOf(id)] as const).filter(([, value]) => value !== undefined)), first: row.first_name, last: row.last_name, email: row.email }];
  }));
}
/** A stored snapshot; `{}` when it is broken. */
const snapshotOf = (json: string): Partial<PlayerSnapshot> => { try { const value: unknown = JSON.parse(json); return value && typeof value === "object" && !Array.isArray(value) ? value : {}; } catch { return {}; } };

/**
 * One player's write. `seen` and `fieldsReadAt`: what it was worked out from (`RowState`). `version`: how new its level and positions are (when GHL was asked, or the time of a portal
 * save that set one of them); null when it says nothing about them.
 */
type Write = { id: string; seen: RowState; fieldsReadAt: string; version: string | null; first?: string; last?: string; email?: string };
/** A write of whole copies: `list` and `contact` replace them, and without a `contact` (one too large) `custom` patches its fields. What is absent stays. */
export type CopyWrite = Write & { list?: string; contact?: ContactCopy; custom?: Record<string, unknown> };
/** The sync's write: only what it owns. `level`: the level and position keys of the snapshot and (`custom`) the fields of the contact copy, each with its value or null for none. */
export type SyncWrite = Write & { version: string; first: string; last: string; email: string; level?: Record<string, unknown>; custom?: Record<string, unknown> };

/** Why a GHL read is not written: the row's level and positions (or the whole copy, for a write of one) are as new as the read or newer, or the player was anonymised. */
export type NotWritten = "newer" | "anonymised";
const notWritten = (read: GhlRead, held: HeldPlayer, whole: boolean): NotWritten | undefined =>
  held.anonymised ? "anonymised" : [versionOf(held.row), ...(whole ? [held.row.copiedAt] : [])].some(time => time !== null && time >= read.readAt) ? "newer" : undefined;
/** GHL's read merged into what D1 holds by the one rule (`mergeGhl`), with every level and position field of the contact copy by its key; a key of an older field list gets null. */
function merged(read: GhlRead, held: HeldPlayer) {
  const { contact, next } = mergeGhl(read.contact, held, read.defs), values = valuesOf(contact), custom: Record<string, unknown> = {};
  for (const id of levelPositionFields(read.defs)) for (const [index, key] of copyKeysOf(id, read.fields).entries()) custom[key] = index ? null : values.get(id) ?? null;
  return { contact, next, custom };
}
const writeOf = (read: GhlRead, held: HeldPlayer) => {
  const { first, last, email } = contactRow(importContact(read.contact, read.defs, read.fields));
  return { id: read.contact.id, seen: held.row, fieldsReadAt: read.fieldsReadAt, version: read.readAt, first, last, email };
};
/**
 * Issue #876: a GHL read as the write of the whole contact, for the refreshes, the import by email and the new-flow copy. The level and positions come from one rule (`mergeGhl`) and go
 * to both copies. At equal times the first write wins.
 */
export function ghlWrite(read: GhlRead, held: HeldPlayer): CopyWrite | NotWritten {
  const refused = notWritten(read, held, true);
  if (refused) return refused;
  const { contact, next, custom } = merged(read, held), row = importContact(contact, read.defs, read.fields);
  return { ...writeOf(read, held), custom, list: JSON.stringify(withLevelPositions(JSON.parse(row.listJson) as PlayerSnapshot, next)), contact: row.copy };
}
/**
 * A GHL read as the regular and manual sync write it (#532 decision 6): the names and email, and a migrated player's level and positions. A new-flow player gets only the names and
 * email, as before: the copy's level and positions come before their plan's in matching. The names and email of a row whose full copy (a portal save, a refresh) is newer than the read
 * stay. `changed`: whether there is anything new.
 */
export function syncWrite(read: GhlRead, held: HeldPlayer): { write: SyncWrite; changed: boolean } | NotWritten {
  const refused = notWritten(read, held, false);
  if (refused) return refused;
  const names = writeOf(read, held), older = held.row.copiedAt !== null && held.row.copiedAt >= read.readAt;
  const renamed = !older && (names.first !== held.first || names.last !== held.last || names.email !== held.email);
  if (held.newFlow) return { write: names, changed: renamed };
  const { next, custom } = merged(read, held), level = levelPositionKeys(next);
  const moved = JSON.stringify(level) !== JSON.stringify(levelPositionKeys(levelPositionsOf(held.snapshot))) || Object.entries(custom).some(([key, value]) => JSON.stringify(value) !== JSON.stringify(held.custom[key] ?? null));
  return { write: { ...names, ...(moved ? { level, custom } : {}) }, changed: renamed || moved };
}

const HAS_COPY = "CASE WHEN json_valid(player_contacts.contact_json) THEN json_type(player_contacts.contact_json, '$.custom') = 'object' ELSE 0 END";
const PATCHED_CONTACT = `WHEN ${field("custom")} IS NOT NULL AND ${HAS_COPY} THEN json_patch(contact_json, json_object('custom', json(${field("custom")}))) ELSE contact_json END`;
/** The time of the write (`Write.version`), never one before the row's. */
const NEXT_VERSION = `max(coalesce(${field("version")}, ''), coalesce(ghl_read_at, contact_copied_at, ''))`;
/**
 * THE write of whole copies (`CopyWrite`s): the refreshes, the import by email, the new-flow copy and the portal saves. The names, email and both copies in one UPDATE, each row only
 * while it is as the write saw it. Returns the contact ids written, so the caller works the others out again. Never `status`, `last_write_id`, `added_by` or a pause.
 */
export const copyWriteStatement = (database: D1Database, writes: string, now: string) =>
  database.prepare(`UPDATE player_contacts SET first_name = coalesce(${field("first")}, first_name), last_name = coalesce(${field("last")}, last_name), email = coalesce(${field("email")}, email), list_json = coalesce(${field("list")}, list_json),
      contact_json = CASE WHEN ${field("contact")} IS NOT NULL THEN ${field("contact")} ${PATCHED_CONTACT},
      contact_copied_at = CASE WHEN ${field("contact")} IS NOT NULL THEN ?1 ELSE contact_copied_at END, ghl_read_at = ${NEXT_VERSION}, updated_at = ?1
    FROM json_each(?2) AS j WHERE ${STILL} AND ${SAME_COPY} RETURNING contact_id`).bind(now, writes);
/** A sync's read is newer than the row's level and positions. */
const NEWER = `coalesce(player_contacts.ghl_read_at, player_contacts.contact_copied_at, '') < ${field("version")}`;
/** The names and email of the row are from before the sync's read. */
const synced = (column: string, name: string) => `${column} = CASE WHEN coalesce(player_contacts.contact_copied_at, '') < ${field("version")} THEN ${field(name)} ELSE ${column} END`;
/**
 * THE write of the sync (`SyncWrite`s): the names and email, and only the level and position keys of both copies. `json_patch` sets the keys it is given and removes those that are
 * null; it never touches another key, so a portal save of another field and a sync do not get in each other's way.
 */
export const syncWriteStatement = (database: D1Database, writes: string, now: string) =>
  database.prepare(`UPDATE player_contacts SET ${synced("first_name", "first")}, ${synced("last_name", "last")}, ${synced("email", "email")},
      list_json = CASE WHEN ${field("level")} IS NOT NULL THEN json_patch(CASE WHEN json_valid(list_json) THEN CASE json_type(list_json) WHEN 'object' THEN list_json ELSE '{}' END ELSE '{}' END, ${field("level")}) ELSE list_json END,
      contact_json = CASE ${PATCHED_CONTACT}, ghl_read_at = ${field("version")}, updated_at = ?1
    FROM json_each(?2) AS j WHERE ${STILL} AND ${NEWER} RETURNING contact_id`).bind(now, writes);
/** The sync's players with nothing new: only the time of the read, so an older read that is still on its way cannot put older values in their place. */
export const readTimeStatement = (database: D1Database, writes: string) =>
  database.prepare(`UPDATE player_contacts SET ghl_read_at = ${field("version")} FROM json_each(?1) AS j WHERE ${STILL} AND ${NEWER} RETURNING contact_id`).bind(writes);

/** How often a write is worked out again when the row changed since it was read. */
export const WRITE_TRIES = 3;
const ANONYMISED = "This player was anonymised, so nothing was copied from GHL.";
/** Every try found the row changed. Nothing was written. */
const changedMeanwhile = () => new GhlError("This player was changed while GHL was being read. Try again.", 503);
/** `landed`: the ids written. `tooLarge`: the ids left out for their size. */
export type ChunkedWrite = { landed: string[]; tooLarge: string[]; failed: boolean };

/**
 * Writes items in byte-bounded chunks, one batch each, in order (decisions 6 and 7). Chunks are idempotent, so a failed one stops the write and keeps the earlier ones:
 * the next run repairs them. An item that alone passes the limit is skipped with a logged event and counted, never failing the write.
 */
export async function writeChunks(database: D1Database, items: readonly Write[], statement: (json: string) => D1PreparedStatement, event: string): Promise<ChunkedWrite> {
  const { chunks, tooLarge: large } = chunkByBytes(items, COPY_JSON_LIMIT), tooLarge = large.map(item => item.id), landed: string[] = [];
  if (tooLarge.length) console.error(JSON.stringify({ event: "player_copy_too_large", from: event, count: tooLarge.length }));
  for (const chunk of chunks) {
    try { const [result] = await database.batch<{ contact_id: string }>([statement(JSON.stringify(chunk))]); landed.push(...result.results.map(row => row.contact_id)); }
    catch { console.error(JSON.stringify({ event: `${event}_chunk_failed` })); return { landed, tooLarge, failed: true }; }
  }
  return { landed, tooLarge, failed: false };
}

/** The contact as the D1 copy has it (`player_contacts.contact_json`, with `ghl_fields`), or undefined without a copy. D1 only, never GHL. */
export async function storedContact(database: D1Database, contactId: string): Promise<{ contact: GhlContact; fields: GhlField[] } | undefined> {
  const row = await database.prepare("SELECT contact_json, contact_copied_at FROM player_contacts WHERE contact_id = ?").bind(contactId).first<{ contact_json: string; contact_copied_at: string | null }>();
  const copy = row?.contact_copied_at ? parseCopy(row.contact_json) : null;
  if (!copy) return undefined;
  const fields = (await database.prepare("SELECT id, field_key, name, data_type FROM ghl_fields ORDER BY id").all<GhlFieldRow>()).results.map(fieldOfRow);
  return { contact: fromCopy(copy, fields), fields };
}

let defsCache: { signature: string; defs: FieldDefs } | undefined;
/** The matched player fields of a stored field list. Matching ranks every field per label, so it runs once per distinct list, not once per request. */
function storedDefs(fields: readonly GhlField[]): FieldDefs {
  const signature = fields.map(entry => `${entry.id}\u0000${entry.fieldKey}\u0000${entry.name}`).join("\u0001");
  if (defsCache?.signature !== signature) defsCache = { signature, defs: matchFieldDefs(fields) };
  return defsCache.defs;
}

/**
 * The player's profile from the D1 copy, rehydrated to GHL's shape and mapped as before (decision 9), with when it was copied; undefined when there is no row or no copy.
 * With an empty `ghl_fields` the field list is read live (only before the first import or sync), unless `d1Only` (issue #538: the render path never asks GHL), which then
 * answers undefined, as with no copy.
 */
export async function storedProfile(config: GhlConfig, database: D1Database, contactId: string, { d1Only = false }: { d1Only?: boolean } = {}): Promise<StoredProfile | undefined> {
  const [row, rows] = await Promise.all([
    database.prepare("SELECT contact_json, contact_copied_at, list_json FROM player_contacts WHERE contact_id = ?").bind(contactId).first<{ contact_json: string; contact_copied_at: string | null; list_json: string }>(),
    storedFieldsStatement(database).all<StoredFieldRow>().then(result => result.results),
  ]);
  const copy = row?.contact_copied_at ? parseCopy(row.contact_json) : null;
  if (!copy || !row?.contact_copied_at) return undefined;
  if (!rows.length && d1Only) return undefined;
  const stored = rows.map(fieldOfRow), list = rows.length ? { fields: stored, defs: storedDefs(stored), fieldsReadAt: rows[0].read_at ?? "" } : await getFieldList(config);
  return { ...profileAs(fromCopy(copy, list.fields), row.list_json, list.defs), copiedAt: row.contact_copied_at, fields: list.fields, fieldsReadAt: list.fieldsReadAt };
}
type StoredProfile = { player: GhlPlayerDetail; copiedAt: string; contact: GhlContact; fields: GhlField[]; fieldsReadAt: string };
/** A contact with the level and positions the Players list shows (`asPlayersShow`). */
function profileAs(found: GhlContact, listJson: string, defs: FieldDefs): { player: GhlPlayerDetail; contact: GhlContact } {
  const { contact, shown } = asPlayersShow(found, snapshotOf(listJson), defs);
  return { player: withLevelPositions(mapPlayerDetail(contact, defs), shown), contact };
}

/**
 * Issue #702: the profile from the D1 copy only (`storedProfile` with `d1Only`), for the Shortlist form's staff view and the grandfathering job: undefined with no copy or no stored
 * field list. Never GHL, so the GHL config `storedProfile` takes is never read here.
 */
export const copiedProfile = (database: D1Database, contactId: string) => storedProfile(undefined as unknown as GhlConfig, database, contactId, { d1Only: true });

/**
 * The profile Player Detail and Home show (decisions 2, 4 and 5): the D1 copy when there is one, with no GHL call; else GHL live, as before plan 0084, and nothing
 * is stored. Undefined when neither has the player.
 */
export type PlayerProfile = { player: GhlPlayerDetail; copiedAt: string | null; contact: GhlContact; fields: GhlField[] };
export async function playerProfile(config: GhlConfig, database: D1Database, contactId: string): Promise<PlayerProfile | undefined> {
  const stored = await storedProfile(config, database, contactId);
  if (stored) return stored;
  const found = await getPlayerContact(config, contactId);
  if (!found) return undefined;
  const listJson = await database.prepare("SELECT list_json FROM player_contacts WHERE contact_id = ?").bind(contactId).first<string>("list_json");
  return { ...profileAs(found.contact, listJson ?? "{}", found.defs), copiedAt: null, fields: found.fields };
}

/**
 * The player a portal save writes the copies of (issue #876), with what the write is decided on: the D1 copy, or without one the contact read from GHL now, merged as every GHL read is
 * (`mergeGhl`) and as new as that read (`version`). "missing" when neither has the player, "newer" when the row changed since GHL was asked.
 */
export async function profileToSave(config: GhlConfig, database: D1Database, contactId: string): Promise<Pick<PlayerProfile, "player" | "contact" | "fields"> & Pick<Write, "seen" | "fieldsReadAt" | "version"> | "missing" | "no_row" | NotWritten> {
  const state = await rowState(database, contactId);
  if (!state) return "no_row";
  if (state.anonymised) return "anonymised";
  const stored = await storedProfile(config, database, contactId);
  if (stored) return { ...stored, seen: state.row, version: null };
  const found = await getPlayerContact(config, contactId);
  if (!found) return "missing";
  const read = await withNewestFields(database, found), held = (await heldPlayers(database, [contactId], read.defs, read.fields)).get(contactId);
  if (!held) return "no_row";
  const refused = notWritten(read, held, true);
  if (refused) return refused;
  const { contact, next } = merged(read, held);
  return { player: withLevelPositions(mapPlayerDetail(contact, read.defs), next), contact, fields: read.fields, seen: held.row, fieldsReadAt: read.fieldsReadAt, version: read.readAt };
}

/**
 * Refresh from GHL (plan 0084): one player's contact and the field list read live (reads only, so it runs on staging too), then `ghl_fields` and the row updated
 * from it (`ghlWrite`), in one batch; never the status, nor the level of a player with a range set in the portal. Answers the new `contact_copied_at`, or "missing" when D1 has no such
 * player or GHL has no such player-type contact (nothing written). A row that changed while GHL answered is newer, so GHL is read again. An anonymised player is a `GhlError`
 * 409, and a GHL failure throws `GhlError`, both before anything is written.
 */
export async function refreshPlayer(config: GhlConfig, database: D1Database, contactId: string, actor?: { id: string }): Promise<{ copiedAt: string } | "missing"> {
  if (!(await database.prepare("SELECT 1 AS found FROM player_contacts WHERE contact_id = ?").bind(contactId).first())) return "missing";
  for (let tries = 0; tries < WRITE_TRIES; tries++) {
    const found = await getPlayerContact(config, contactId);
    if (!found) return "missing";
    const read = await withNewestFields(database, found), held = (await heldPlayers(database, [contactId], read.defs, read.fields)).get(contactId);
    if (!held) return "missing";
    const write = ghlWrite(read, held);
    if (write === "anonymised") throw new GhlError(ANONYMISED, 409);
    if (write === "newer") continue;
    const json = JSON.stringify([write]), now = new Date().toISOString();
    if (new TextEncoder().encode(json).length > COPY_JSON_LIMIT) throw new GhlError("This player's GHL contact is too large to copy.", 413);
    // Sync with GHL by an admin also records a `player.synced` audit row for the player's activity; it only lands when the row is rewritten.
    const same = whileRowIs(contactId, held.row, read.fieldsReadAt);
    const audit = actor ? [database.prepare(`INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json, created_at) SELECT ?, ?, 'player.synced', ?, ?, ? WHERE ${same.sql}`)
      .bind(crypto.randomUUID(), actor.id, actor.id, JSON.stringify({ contactId }), now, ...same.binds)] : [];
    const results = await database.batch([...fieldStatements(database, found.fields, found.fieldsReadAt, now), ...audit, copyWriteStatement(database, json, now)]);
    if (results.at(-1)!.results.length) return { copiedAt: now };
  }
  throw changedMeanwhile();
}

/** Issue #538 (PRD #535, decision 6): how old a D1 copy may be before a read starts a refresh from GHL in the background. */
export const COPY_MAX_AGE_MS = 15 * 60 * 1000;
/** No second background refresh of one copy starts within this time of the last one in this isolate, so a GHL outage does not cost one call per page view. */
export const REFRESH_RETRY_MS = 60 * 1000;

/** Keeps work alive after the response (`ctx.waitUntil` on Workers, see `ghl-copy-runtime.ts`). The work is never awaited by the render. */
export type Defer = (work: Promise<unknown>) => void;

/**
 * What a copy-first read found: the copy (`stale` when it is older than `COPY_MAX_AGE_MS`; a refresh was then started in the background), or none (`status: "none"`):
 * the caller renders the part that needs GHL in its own Suspense, never before the shell.
 */
export type CopyFirst<T> = { status: "copy"; value: T; copiedAt: string; stale: boolean } | { status: "none" };

/** The refreshes this isolate started, by key: the running one (one at a time) and when the last one started. Keys hold IDs only; they are never logged. */
const refreshes = new Map<string, { running?: Promise<unknown>; startedAt: number }>();
const REFRESH_KEYS = 500;

/**
 * Issue #538 (PRD #535, AC 6): the shared copy-first read. `read` answers the D1 copy and when it was taken; it must not call GHL. A copy older than `maxAgeMs` is answered
 * as it is, and `refresh` (GHL to D1) is handed to `defer` without being awaited: the next render shows the new copy. One refresh per key at a time in this isolate, and none
 * again within `REFRESH_RETRY_MS`. A failed refresh never reaches the page: it logs `<event>_refresh_failed` with the GHL status only (no ID, name or email).
 * With no copy the answer is `none`, and nothing is started: the caller's streamed section reads GHL (or another source) itself.
 * #539 reuses this for the guardian card (the player's own contact) and the onboarding lead contact.
 */
export async function copyFirst<T>(options: {
  key: string; read: () => Promise<{ value: T; copiedAt: string } | undefined>; refresh: () => Promise<unknown>; defer: Defer; event: string; now?: number; maxAgeMs?: number;
}): Promise<CopyFirst<T>> {
  const found = await options.read();
  if (!found) return { status: "none" };
  const now = options.now ?? Date.now(), copied = Date.parse(found.copiedAt);
  const stale = !Number.isFinite(copied) || now - copied > (options.maxAgeMs ?? COPY_MAX_AGE_MS);
  if (stale) startRefresh(options.key, options.refresh, options.defer, options.event, now);
  return { status: "copy", value: found.value, copiedAt: found.copiedAt, stale };
}

function startRefresh(key: string, refresh: () => Promise<unknown>, defer: Defer, event: string, now: number) {
  const last = refreshes.get(key);
  if (last?.running || (last && now - last.startedAt < REFRESH_RETRY_MS)) return;
  if (refreshes.size >= REFRESH_KEYS) refreshes.delete(refreshes.keys().next().value!);
  const entry: { running?: Promise<unknown>; startedAt: number } = { startedAt: now };
  const running = Promise.resolve().then(refresh).then(result => {
    if (result === "missing") console.warn(JSON.stringify({ event: `${event}_refresh_missing` }));
  }, (error: unknown) => {
    console.error(JSON.stringify({ event: `${event}_refresh_failed`, ...(error instanceof GhlError ? { status: error.status, ...(error.upstream ? { upstream: error.upstream } : {}) } : {}) }));
  }).finally(() => { entry.running = undefined; });
  entry.running = running;
  refreshes.set(key, entry);
  defer(running);
}

/** For tests: forget every refresh this isolate started. */
export const resetCopyRefreshes = () => refreshes.clear();

/**
 * Issue #538: one player's profile, copy first (`copyFirst`): the D1 copy with no GHL call (`storedProfile` with `d1Only`), and a stale copy refreshed with `refreshPlayer`
 * after the response. `none`: no copy (or no `ghl_fields` yet); `playerProfile` (GHL live) is then the caller's, in a streamed section.
 */
export function playerCopyFirst(config: GhlConfig, database: D1Database, contactId: string, defer: Defer, now?: number): Promise<CopyFirst<PlayerProfile>> {
  return copyFirst<PlayerProfile>({
    key: `player:${contactId}`, event: "player_copy", defer, now,
    read: async () => { const stored = await storedProfile(config, database, contactId, { d1Only: true }); return stored && { value: stored, copiedAt: stored.copiedAt }; },
    refresh: () => refreshPlayer(config, database, contactId),
  });
}

/** Issue #538: `playerProfile` through `playerCopyFirst`: the copy (a stale one refreshed in the background); with no copy, GHL live as before. For streamed sections only. */
export async function playerProfileCopyFirst(config: GhlConfig, database: D1Database, contactId: string, defer: Defer): Promise<PlayerProfile | undefined> {
  const read = await playerCopyFirst(config, database, contactId, defer);
  return read.status === "copy" ? read.value : playerProfile(config, database, contactId);
}

/** `player_contacts.added_by` of a row written when a new-flow player's contact was linked (issue #516). */
export const NEW_FLOW_COPY_SOURCE = "portal-new-flow";

/**
 * Issue #516: the `player_contacts` row and contact copy of a new-flow (flow-2) player, written when setup links their real GHL contact, so their pages read D1, not GHL live.
 * The same read (`getPlayerContact`) and mapping (`importContact`) as the import and Refresh, so the row has the same shape. Never migrated: `migrated_live_at` stays NULL (the
 * player is live by `profile_live_at` only), and the flow-2 registration keeps the status sync off it (#502 decision 2). A new row starts as Onboarding, never with GHL's status
 * (`newContactStatusSql`, QA F1). An existing row gets the names, list columns and copy, as a Refresh; its status is set by `resetNewFlowRow` (QA round 2), never here.
 * Answers the contact GHL returned (setup re-uses it for its first WhatsApp recipient check, QA F2), or undefined when GHL has no player-type contact with the ID (nothing
 * written). GHL or D1 failures throw; the caller logs them and leaves the copy to the nightly sync.
 */
export async function copyNewFlowContact(config: GhlConfig, database: D1Database, contactId: string, now = new Date().toISOString()): Promise<GhlContact | undefined> {
  for (let tries = 0; tries < WRITE_TRIES; tries++) {
    const found = await getPlayerContact(config, contactId);
    if (!found) return undefined;
    const read = await withNewestFields(database, found), held = (await heldPlayers(database, [contactId], read.defs, read.fields)).get(contactId);
    const contact = importContact(read.contact, read.defs, read.fields), row = contactRow(contact);
    const fits = new TextEncoder().encode(JSON.stringify(contact.copy)).length <= COPY_JSON_LIMIT, copy = fits ? JSON.stringify(contact.copy) : null;
    if (!fits) console.error(JSON.stringify({ event: "player_copy_too_large", from: "new_flow_copy", count: 1 }));
    // The status: `newContactStatusSql` with the contact ID bound twice (its two registration checks), then GHL's status for a contact that is not new-flow.
    const item = held && ghlWrite(read, held);
    if (item === "anonymised") throw new GhlError(ANONYMISED, 409);
    if (item === "newer") continue;
    const write = item ? copyWriteStatement(database, JSON.stringify([{ ...item, ...(fits ? {} : { contact: undefined }) }]), now)
      : database.prepare(`INSERT INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, contact_json, contact_copied_at, added_by, created_at, updated_at, migrated_live_at, ghl_status, ghl_read_at)
          SELECT ?, ?, ?, ?, ${newContactStatusSql("?", "?")}, ?, coalesce(?, '{}'), ?, ?, ?, ?, NULL, ?, ? WHERE ${NO_NEWER_FIELDS} ON CONFLICT (contact_id) DO NOTHING RETURNING contact_id`)
        .bind(contact.contactId, row.first, row.last, row.email, contact.contactId, contact.contactId, contact.ghlStatus ?? "onboarding", row.list, copy, copy && now, NEW_FLOW_COPY_SOURCE, now, now, contact.ghlStatus, read.readAt, read.fieldsReadAt);
    const results = await database.batch([...fieldStatements(database, found.fields, found.fieldsReadAt, now), write]);
    if (results.at(-1)!.results.length) return found.contact;
  }
  throw changedMeanwhile();
}

/**
 * Issue #516 QA round 2 (insert order), narrowed by Opus QA O1: the sync or an import can add the row in the race between the flow-2 registration and setup linking the
 * contact. With no new-flow link yet, it went in as a migrated player (GHL's status, `migrated_live_at` set). Only that row, added at or after the registration
 * (`player_contacts.created_at` >= the registration's `created_at`; both ISO times written by the portal), goes back to a new-flow player's state: Onboarding,
 * `migrated_live_at` NULL, and an open pause closed. A row older than the registration is a long-standing migrated player whose email got a flow-2 registration: it is
 * kept as it is ("kept", the caller logs a warning for staff). A row without `migrated_live_at` (a status the portal set) is never touched ("none"). Idempotent.
 */
export async function resetNewFlowRow(database: D1Database, contactId: string, submissionId: string, now: string): Promise<"reset" | "kept" | "none"> {
  const writeId = crypto.randomUUID();
  const [reset] = await database.batch([
    database.prepare(`UPDATE player_contacts SET status = 'onboarding', migrated_live_at = NULL, last_write_id = ?, updated_at = ? WHERE contact_id = ? AND migrated_live_at IS NOT NULL
        AND created_at >= (SELECT s.created_at FROM onboarding_submissions s WHERE s.id = ?)`)
      .bind(writeId, now, contactId, submissionId),
    database.prepare("UPDATE player_pause SET resumed_at = ?, resumed_by_user_id = NULL WHERE contact_id = ? AND resumed_at IS NULL AND EXISTS (SELECT 1 FROM player_contacts WHERE contact_id = ? AND last_write_id = ?)")
      .bind(now, contactId, contactId, writeId),
  ]);
  if ((reset.meta.changes ?? 0) > 0) return "reset";
  return await database.prepare("SELECT 1 AS found FROM player_contacts WHERE contact_id = ? AND migrated_live_at IS NOT NULL").bind(contactId).first() ? "kept" : "none";
}
