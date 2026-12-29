import { chunkByBytes, fieldOfRow, fromCopy, parseCopy } from "@/lib/ghl-contact";
import type { GhlFieldRow } from "@/lib/ghl-contact";
import { contactRow, importContact } from "@/lib/player-import";
import type { ImportContact, PlayerSnapshot } from "@/lib/player-import";
import { newContactStatusSql, newFlowContactSql } from "@/lib/player-stage";
import { prefillPositions } from "@/lib/field-lists";
import { PLAYING_LEVEL_FIELD_ID, mapPlayer, mapPlayerDetail, matchFieldDefs } from "@/lib/players";
import type { FieldDefs, GhlContact, GhlField, GhlPlayerDetail } from "@/lib/players";
import { getContactFields, getFieldDefs, getPlayerContact, GhlError } from "./ghl";
import type { GhlConfig } from "./ghl";

/**
 * The D1 copy of each player's GHL contact (plan 0084): the cached field list (`ghl_fields`), the copy's writes in byte-bounded chunks, and the profile read
 * that Player Detail and the player's own Home use (D1 first, GHL live only when there is no copy). Nothing here writes to GHL.
 */

/** The most one chunk's JSON may take (bytes): D1 takes at most 2 MB in one bound value. The same limit as the import apply (APPLY_JSON_LIMIT). */
export const COPY_JSON_LIMIT = 1_800_000;

/**
 * The statements that make `ghl_fields` the given list: an upsert of every field and a delete of the rows GHL no longer returns. Empty when GHL returned no field,
 * so a bad answer never empties the table.
 */
export function fieldStatements(database: D1Database, fields: readonly GhlField[], now: string): D1PreparedStatement[] {
  const rows = fields.filter(field => field.id).map(field => ({ id: field.id, key: field.fieldKey || field.id, name: field.name ?? "", type: field.dataType ?? "" }));
  if (!rows.length) return [];
  const json = JSON.stringify(rows), field = (name: string) => `json_extract(j.value, '$.${name}')`;
  return [
    database.prepare(`INSERT INTO ghl_fields (id, field_key, name, data_type, updated_at) SELECT ${field("id")}, ${field("key")}, ${field("name")}, ${field("type")}, ? FROM json_each(?) AS j WHERE true
      ON CONFLICT (id) DO UPDATE SET field_key = excluded.field_key, name = excluded.name, data_type = excluded.data_type, updated_at = excluded.updated_at`).bind(now, json),
    database.prepare("DELETE FROM ghl_fields WHERE id NOT IN (SELECT json_extract(value, '$.id') FROM json_each(?))").bind(json),
  ];
}

/** Writes `ghl_fields` (one batch). */
export async function saveFields(database: D1Database, fields: readonly GhlField[], now = new Date().toISOString()) {
  const statements = fieldStatements(database, fields, now);
  if (statements.length) await database.batch(statements);
}

const field = (name: string) => `json_extract(j.value, '$.${name}')`;
/** Names, email, list columns and the copy of every player in the JSON (one chunk). Never `status`, `last_write_id`, `added_by` or a pause. */
export const refreshStatement = (database: D1Database, json: string, now: string) =>
  database.prepare(`UPDATE player_contacts SET first_name = ${field("first")}, last_name = ${field("last")}, email = ${field("email")}, list_json = ${field("list")},
    contact_json = ${field("contact")}, contact_copied_at = ?, updated_at = ? FROM json_each(?) AS j WHERE player_contacts.contact_id = ${field("id")}`).bind(now, now, json);
/** Issue #844 (review 5): `refreshStatement` without the names and email, for the level save, so it never rolls back what Sync now wrote to them (`syncStatement`). */
export const copyStatement = (database: D1Database, json: string, now: string) =>
  database.prepare(`UPDATE player_contacts SET list_json = ${field("list")}, contact_json = ${field("contact")}, contact_copied_at = ?, updated_at = ?
    FROM json_each(?) AS j WHERE player_contacts.contact_id = ${field("id")}`).bind(now, now, json);
/** One player of a sync chunk. `level` and `positions` patch the two copies; null leaves them as they are. */
export type SyncItem = { id: string; first: string; last: string; email: string; level: CopyPatch | null; positions: CopyPatch | null };
/** RFC 7396 patches (`null` removes a key): of `list_json`, and of `contact_json.custom`. */
type CopyPatch = { list: Partial<Record<keyof PlayerSnapshot, unknown>>; custom: Record<string, unknown> };
/** What the sync merges GHL's level and positions into: the player's copies now. `newFlow`: `newFlowContactSql`. */
export type HeldCopy = { newFlow: boolean; list: Partial<PlayerSnapshot>; custom: Record<string, unknown> };
/** The key a custom field has in the contact copy. */
const copyKeys = (fields: readonly GhlField[], ids: readonly string[]) => fields.filter(entry => ids.includes(entry.id)).map(entry => entry.fieldKey || entry.id);
const levelKeyOf = (fields: readonly GhlField[]) => copyKeys(fields, [PLAYING_LEVEL_FIELD_ID])[0] ?? null;
const levelKeys = (defs: FieldDefs, fields: readonly GhlField[]) => copyKeys(fields, [PLAYING_LEVEL_FIELD_ID, ...defs.levelText.map(entry => entry.id)]);
const positionKeys = (defs: FieldDefs, fields: readonly GhlField[]) => copyKeys(fields, [...defs.primaryPosition, ...defs.secondaryPosition, ...defs.positions].map(entry => entry.id));
const filled = (value: unknown) => (Array.isArray(value) ? value.length > 0 : String(value ?? "").trim() !== "");
const pick = (custom: Record<string, unknown>, keys: readonly string[]) => Object.fromEntries(keys.filter(key => filled(custom[key])).map(key => [key, custom[key]]));

/** The copies of the sync's players that D1 already has, by contact ID: only the fields `syncItem` merges. */
export async function heldCopies(database: D1Database, contactIds: readonly string[], defs: FieldDefs, fields: readonly GhlField[]): Promise<Map<string, HeldCopy>> {
  const { results } = await database.prepare(`SELECT c.contact_id, ${newFlowContactSql("c.contact_id")} AS new_flow,
      CASE WHEN json_valid(c.list_json) THEN json_object('positions', json_extract(c.list_json, '$.positions'), 'primaryPositions', json_extract(c.list_json, '$.primaryPositions'),
        'secondaryPositions', json_extract(c.list_json, '$.secondaryPositions'), 'listedPositions', json_extract(c.list_json, '$.listedPositions')) ELSE '{}' END AS list,
      CASE WHEN json_valid(c.contact_json) THEN (SELECT json_group_object(k.value, json_extract(c.contact_json, '$.custom."' || k.value || '"')) FROM json_each(?2) k) ELSE '{}' END AS custom
    FROM player_contacts c WHERE c.contact_id IN (SELECT value FROM json_each(?1))`)
    .bind(JSON.stringify(contactIds), JSON.stringify([...new Set([...levelKeys(defs, fields), ...positionKeys(defs, fields)])].filter(key => !key.includes('"')))).all<{ contact_id: string; new_flow: number; list: string; custom: string }>();
  return new Map(results.map(row => [row.contact_id, { newFlow: row.new_flow === 1, list: JSON.parse(row.list) as HeldCopy["list"], custom: JSON.parse(row.custom) as HeldCopy["custom"] }]));
}

/**
 * Issue #876 (owner decision, 29 Dec 2026): one contact of the regular sync: the names and email, and now the level and positions. Each GHL field is merged on its own: one that is
 * absent or blank in GHL keeps what the copies have, so a player seeded from the sheet keeps what GHL never had; Sync with GHL on Player Detail takes GHL as it is. A new-flow
 * player gets the names and email only, as before: the copy's level and positions come before their plan's in matching.
 */
export function syncItem(contact: ImportContact, held: HeldCopy, defs: FieldDefs, fields: readonly GhlField[]): SyncItem {
  const names = { id: contact.contactId, first: contact.firstName, last: contact.lastName, email: contact.email };
  if (held.newFlow) return { ...names, level: null, positions: null };
  const level = pick(contact.copy.custom, levelKeys(defs, fields)), positions = pick(contact.copy.custom, positionKeys(defs, fields));
  const merged = mapPlayer(fromCopy({ id: contact.contactId, custom: { ...held.custom, ...level, ...positions } }, fields), defs);
  // A player with no contact copy has only the snapshot; one from before #153 has no split, and then its positions stand for the half GHL does not name.
  const kept = (split: "primaryPositions" | "secondaryPositions") => (merged[split]?.length ? merged[split] : held.list[split] ?? held.list.positions ?? []);
  const primary = kept("primaryPositions"), secondary = kept("secondaryPositions").filter(code => !primary.includes(code)), main = [...primary, ...secondary];
  const listed = prefillPositions(main).codes.length ? null : merged.listedPositions ?? held.list.listedPositions ?? null;
  return {
    ...names,
    level: filled(Object.keys(level)) && merged.level ? { list: { level: merged.level, levelFrom: merged.levelFrom ?? null }, custom: level } : null,
    positions: filled(Object.keys(positions)) ? { list: { positions: main, primaryPositions: primary, secondaryPositions: secondary, listedPositions: listed }, custom: positions } : null,
  };
}

/** Patches of the two copies that put the upper end of a saved range (`r`, a `player_level_ranges` row) in as the level. `key`: the Application Playing Level's key in the contact copy. */
const heldList = "json_object('level', r.level_to, 'levelFrom', NULL)";
const heldCustom = (key: string) => `CASE WHEN ${key} IS NULL THEN '{}' ELSE json_object(${key}, r.level_to) END`;
/** A copy with patches applied, or as it is when it is not JSON (`json_patch` fails the whole statement on one bad row). */
const patchedList = (patches: readonly string[]) => `CASE WHEN json_valid(c.list_json) THEN ${patches.reduce((json, patch) => `json_patch(${json}, ${patch})`, "c.list_json")} ELSE c.list_json END`;
/** The same for the custom fields of the contact copy; a player with no copy (`{}`) gets none. */
const patchedContact = (patches: readonly string[]) => `CASE WHEN json_valid(c.contact_json) THEN CASE WHEN json_type(c.contact_json, '$.custom') = 'object'
    THEN ${patches.reduce((json, patch) => `json_patch(${json}, json_object('custom', json(${patch})))`, "c.contact_json")} ELSE c.contact_json END ELSE c.contact_json END`;

/**
 * Issue #876 (owner decision, 29 Dec 2026, narrowing #844's criterion 11): only staff change the level of a player with a level range set in the portal. After a statement that wrote GHL's
 * contact into the copies, this one (same batch) puts the range's upper end back as the level in both, so the range still shows and a later save of another field keeps it.
 */
const keepRangeStatement = (database: D1Database, contactId: string, fields: readonly GhlField[]) =>
  database.prepare(`UPDATE player_contacts SET list_json = held.list, contact_json = held.contact
      FROM (SELECT c.contact_id, ${patchedList([heldList])} AS list, ${patchedContact([heldCustom("?2")])} AS contact FROM player_contacts c JOIN player_level_ranges r ON r.contact_id = c.contact_id WHERE c.contact_id = ?1) AS held
      WHERE player_contacts.contact_id = held.contact_id`).bind(contactId, levelKeyOf(fields));

/** `portal_settings`: when the newest sync that got as far as writing began to read GHL (ISO time). */
const SYNC_READ_KEY = "ghl_sync_read_at";
/** Marks this sync's read as the newest, unless a later one is already marked. Run before the first `syncStatement`, so a later sync's values are never there without its mark. */
export const markSyncRead = (database: D1Database, readAt: string) =>
  database.prepare(`INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES (?, ?, ?, 'ghl-sync')
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by WHERE excluded.value > portal_settings.value`).bind(SYNC_READ_KEY, readAt, readAt).run();

/**
 * The regular sync's write of one chunk (`SyncItem`s): the names, email, level and positions of each player, only where one changed, so `refreshed` counts real changes. Issue #532
 * (decision 6) still holds for every other field of the two copies. The level of a player with a range set in the portal stays. `readAt` is when the sync began to read GHL: a
 * copy written after it, or a later sync's read (`markSyncRead`), is newer than what this one read, so the level and positions stay.
 */
export function syncStatement(database: D1Database, json: string, now: string, readAt: string) {
  const patch = (path: string) => `COALESCE(${field(path)}, '{}')`, level = (path: string) => `CASE WHEN r.contact_id IS NULL THEN ${patch(path)} ELSE '{}' END`;
  const newer = `(c.contact_copied_at > ?3 OR (SELECT s.value FROM portal_settings s WHERE s.key = '${SYNC_READ_KEY}') > ?3)`;
  return database.prepare(`UPDATE player_contacts SET first_name = next.first, last_name = next.last, email = next.email, list_json = next.list, contact_json = next.contact, updated_at = ?1
    FROM (SELECT c.contact_id, ${field("first")} AS first, ${field("last")} AS last, ${field("email")} AS email,
        CASE WHEN ${newer} THEN c.list_json ELSE ${patchedList([patch("positions.list"), level("level.list")])} END AS list,
        CASE WHEN ${newer} THEN c.contact_json ELSE ${patchedContact([patch("positions.custom"), level("level.custom")])} END AS contact
      FROM json_each(?2) AS j JOIN player_contacts c ON c.contact_id = ${field("id")} LEFT JOIN player_level_ranges r ON r.contact_id = c.contact_id) AS next
    WHERE player_contacts.contact_id = next.contact_id AND (first_name IS NOT next.first OR last_name IS NOT next.last OR player_contacts.email IS NOT next.email
      OR list_json IS NOT next.list OR contact_json IS NOT next.contact)`).bind(now, json, readAt);
}
export type ChunkedWrite = { written: number; total: number; tooLarge: number; failed: boolean };

/**
 * Writes items in byte-bounded chunks, one batch each, in order (decisions 6 and 7). Chunks are idempotent, so a failed one stops the write and keeps the earlier ones:
 * the next run repairs them. An item that alone passes the limit is skipped with a logged event and counted, never failing the write.
 */
export async function writeChunks<T>(database: D1Database, items: readonly T[], statement: (json: string) => D1PreparedStatement, event: string): Promise<ChunkedWrite> {
  const { chunks, tooLarge } = chunkByBytes(items, COPY_JSON_LIMIT);
  if (tooLarge.length) console.error(JSON.stringify({ event: "player_copy_too_large", from: event, count: tooLarge.length }));
  let written = 0;
  for (const chunk of chunks) {
    try { const [result] = await database.batch([statement(JSON.stringify(chunk))]); written += result.meta.changes ?? 0; }
    catch { console.error(JSON.stringify({ event: `${event}_chunk_failed` })); return { written, total: items.length, tooLarge: tooLarge.length, failed: true }; }
  }
  return { written, total: items.length, tooLarge: tooLarge.length, failed: false };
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
export async function storedProfile(config: GhlConfig, database: D1Database, contactId: string, { d1Only = false }: { d1Only?: boolean } = {}): Promise<{ player: GhlPlayerDetail; copiedAt: string; contact: GhlContact; fields: GhlField[] } | undefined> {
  const [row, rows] = await Promise.all([
    database.prepare("SELECT contact_json, contact_copied_at FROM player_contacts WHERE contact_id = ?").bind(contactId).first<{ contact_json: string; contact_copied_at: string | null }>(),
    database.prepare("SELECT id, field_key, name, data_type FROM ghl_fields ORDER BY id").all<GhlFieldRow>().then(result => result.results),
  ]);
  const copy = row?.contact_copied_at ? parseCopy(row.contact_json) : null;
  if (!copy || !row?.contact_copied_at) return undefined;
  if (!rows.length && d1Only) return undefined;
  const [fields, defs] = rows.length ? [rows.map(fieldOfRow), undefined] : [await getContactFields(config), await getFieldDefs(config)];
  const contact = fromCopy(copy, fields);
  return { player: mapPlayerDetail(contact, defs ?? storedDefs(fields)), copiedAt: row.contact_copied_at, contact, fields };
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
  return found && { player: mapPlayerDetail(found.contact, found.defs), copiedAt: null, contact: found.contact, fields: found.fields };
}

/**
 * Refresh from GHL (plan 0084): one player's contact and the field list read live (reads only, so it runs on staging too), then `ghl_fields` and the row updated
 * from it, in one batch; never the status, nor the level of a player with a range set in the portal (`keepRangeStatement`). Answers the new `contact_copied_at`, or "missing" when D1 has no such player or GHL has no such
 * player-type contact (nothing written). A GHL failure throws `GhlError` before anything is written.
 */
export async function refreshPlayer(config: GhlConfig, database: D1Database, contactId: string, actor?: { id: string }): Promise<{ copiedAt: string } | "missing"> {
  if (!(await database.prepare("SELECT 1 AS found FROM player_contacts WHERE contact_id = ?").bind(contactId).first())) return "missing";
  const found = await getPlayerContact(config, contactId);
  if (!found) return "missing";
  const contact = importContact(found.contact, found.defs, found.fields), now = new Date().toISOString();
  const json = JSON.stringify([{ ...contactRow(contact), contact: contact.copy }]);
  if (new TextEncoder().encode(json).length > COPY_JSON_LIMIT) throw new GhlError("This player's GHL contact is too large to copy.", 413);
  // Sync with GHL by an admin also records a `player.synced` audit row for the player's activity; it only lands when the row was rewritten.
  const audit = actor ? [database.prepare("INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json, created_at) SELECT ?, ?, 'player.synced', ?, ?, ? WHERE EXISTS (SELECT 1 FROM player_contacts WHERE contact_id = ? AND contact_copied_at = ?)")
    .bind(crypto.randomUUID(), actor.id, actor.id, JSON.stringify({ contactId }), now, contactId, now)] : [];
  const before = fieldStatements(database, found.fields, now);
  const results = await database.batch([...before, refreshStatement(database, json, now), keepRangeStatement(database, contactId, found.fields), ...audit]);
  if (!results[before.length].meta.changes) return "missing";
  return { copiedAt: now };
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
  const found = await getPlayerContact(config, contactId);
  if (!found) return undefined;
  const contact = importContact(found.contact, found.defs, found.fields), row = contactRow(contact);
  let copy: string | null = JSON.stringify(contact.copy);
  if (new TextEncoder().encode(copy).length > COPY_JSON_LIMIT) { console.error(JSON.stringify({ event: "player_copy_too_large", from: "new_flow_copy", count: 1 })); copy = null; }
  // The status: `newContactStatusSql` with the contact ID bound twice (its two registration checks), then GHL's status for a contact that is not new-flow.
  await database.batch([
    ...fieldStatements(database, found.fields, now),
    database.prepare(`INSERT INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, contact_json, contact_copied_at, added_by, created_at, updated_at, migrated_live_at, ghl_status)
        VALUES (?, ?, ?, ?, ${newContactStatusSql("?", "?")}, ?, coalesce(?, '{}'), ?, ?, ?, ?, NULL, ?)
        ON CONFLICT (contact_id) DO UPDATE SET first_name = excluded.first_name, last_name = excluded.last_name, email = excluded.email, list_json = excluded.list_json,
          contact_json = coalesce(?, player_contacts.contact_json), contact_copied_at = coalesce(?, player_contacts.contact_copied_at), updated_at = excluded.updated_at`)
      .bind(contact.contactId, row.first, row.last, row.email, contact.contactId, contact.contactId, contact.ghlStatus ?? "onboarding", row.list, copy, copy && now, NEW_FLOW_COPY_SOURCE, now, now, contact.ghlStatus, copy, copy && now),
    keepRangeStatement(database, contact.contactId, found.fields),
  ]);
  return found.contact;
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
