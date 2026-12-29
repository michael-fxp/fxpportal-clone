import { chunkByBytes, fieldOfRow, fromCopy, parseCopy } from "@/lib/ghl-contact";
import type { ContactCopy, GhlFieldRow } from "@/lib/ghl-contact";
import { contactRow, importContact } from "@/lib/player-import";
import type { PlayerSnapshot } from "@/lib/player-import";
import { newContactStatusSql, newFlowContactSql } from "@/lib/player-stage";
import { asPlayersShow, levelPositionFields, levelPositionsOf, mergeGhl, valuesOf, withLevelPositions } from "@/lib/level-positions";
import type { HeldProfile } from "@/lib/level-positions";
import { levelRange } from "@/lib/levels";
import { mapPlayerDetail, matchFieldDefs } from "@/lib/players";
import type { FieldDefs, GhlContact, GhlField, GhlPlayerDetail } from "@/lib/players";
import { getContactFields, getFieldDefs, getPlayerContact, GhlError } from "./ghl";
import type { GhlConfig, GhlRead } from "./ghl";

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
/** A portal save's write (`copyJson` in player-edit.ts): names, email and both copies. `ghl_read_at` is the time of the save, so a GHL read from before it is older. Never `status`, `last_write_id`, `added_by` or a pause. */
export const refreshStatement = (database: D1Database, json: string, now: string) =>
  database.prepare(`UPDATE player_contacts SET first_name = ${field("first")}, last_name = ${field("last")}, email = ${field("email")}, list_json = ${field("list")},
    contact_json = ${field("contact")}, contact_copied_at = ?1, ghl_read_at = ?1, updated_at = ?1 FROM json_each(?2) AS j WHERE player_contacts.contact_id = ${field("id")}`).bind(now, json);
/** Issue #844 (review 5): `refreshStatement` without the names and email, for the level save, so it never rolls back what Sync now wrote to them (`ghlWriteStatement`). */
export const copyStatement = (database: D1Database, json: string, now: string) =>
  database.prepare(`UPDATE player_contacts SET list_json = ${field("list")}, contact_json = ${field("contact")}, contact_copied_at = ?1, ghl_read_at = ?1, updated_at = ?1
    FROM json_each(?2) AS j WHERE player_contacts.contact_id = ${field("id")}`).bind(now, json);

/** What D1 holds of a player when a GHL read arrives (`mergeGhl`), with the names and email. `readAt`: `ghl_read_at`. */
type HeldPlayer = HeldProfile & { readAt: string | null; first: string; last: string; email: string; custom: Record<string, unknown> };
/** The keys a field can have in the contact copy: its GHL key, and its id from a time when GHL's field list did not have it (`toCopy`). */
const copyKeysOf = (id: string, fields: readonly GhlField[]) => [...new Set([fields.find(field => field.id === id)?.fieldKey || id, id])];

/** The players of a GHL read that D1 already has, by contact ID. Of the contact copy only the level and position fields are read. */
export async function heldPlayers(database: D1Database, contactIds: readonly string[], defs: FieldDefs, fields: readonly GhlField[]): Promise<Map<string, HeldPlayer>> {
  const ids = levelPositionFields(defs), keys = ids.flatMap(id => copyKeysOf(id, fields)).filter(key => !key.includes('"'));
  const { results } = await database.prepare(`SELECT c.contact_id, c.first_name, c.last_name, c.email, c.ghl_read_at, c.list_json, ${newFlowContactSql("c.contact_id")} AS new_flow, r.level_from, r.level_to,
      CASE WHEN json_valid(c.contact_json) THEN (SELECT json_group_object(k.value, json_extract(c.contact_json, '$.custom."' || k.value || '"')) FROM json_each(?2) k) ELSE '{}' END AS custom
    FROM player_contacts c LEFT JOIN player_level_ranges r ON r.contact_id = c.contact_id WHERE c.contact_id IN (SELECT value FROM json_each(?1))`)
    .bind(JSON.stringify(contactIds), JSON.stringify(keys)).all<{ contact_id: string; first_name: string; last_name: string; email: string; ghl_read_at: string | null; list_json: string; new_flow: number; level_from: string | null; level_to: string | null; custom: string }>();
  return new Map(results.map(row => {
    const custom = JSON.parse(row.custom) as Record<string, unknown>, valueOf = (id: string) => copyKeysOf(id, fields).map(key => custom[key]).find(value => value !== null && value !== undefined);
    return [row.contact_id, { newFlow: row.new_flow === 1, range: levelRange(row.level_from, row.level_to), snapshot: snapshotOf(row.list_json), custom, readAt: row.ghl_read_at,
      fields: new Map(ids.map(id => [id, valueOf(id)] as const).filter(([, value]) => value !== undefined)), first: row.first_name, last: row.last_name, email: row.email }];
  }));
}
/** A stored snapshot; `{}` when it is broken. */
const snapshotOf = (json: string): Partial<PlayerSnapshot> => { try { const value: unknown = JSON.parse(json); return value && typeof value === "object" && !Array.isArray(value) ? value : {}; } catch { return {}; } };

/**
 * One player of a write from GHL. `seen` is the `ghl_read_at` the write was worked out from, `readAt` when GHL was asked. `list` and `contact` replace the copies; `custom`
 * patches the contact copy's fields (`null` removes one). What is absent stays.
 */
export type GhlWrite = { id: string; seen: string | null; readAt: string; first: string; last: string; email: string; list?: string; contact?: ContactCopy; custom?: Record<string, unknown> };

/**
 * Issue #876: THE write of a GHL read, worked out for one player. Every GHL writer uses it: the sync (`whole` false: the names, email, level and positions, #532 decision 6) and the
 * refreshes, the import by email and the new-flow copy (`whole` true: the whole contact). The level and positions come from one rule (`mergeGhl`) and go to both copies. A new-flow
 * player gets the names and email only from the sync, as before: the copy's level and positions come before their plan's in matching. `changed`: whether the sync has anything new.
 */
export function ghlWrite(read: GhlRead, held: HeldPlayer, whole: boolean): { write: GhlWrite; changed: boolean } {
  const { contact, next } = mergeGhl(read.contact, held, read.defs), row = importContact(contact, read.defs, read.fields);
  const names = { id: row.contactId, seen: held.readAt, readAt: read.readAt, first: row.firstName, last: row.lastName, email: row.email };
  const renamed = names.first !== held.first || names.last !== held.last || names.email !== held.email;
  if (held.newFlow && !whole) return { write: names, changed: renamed };
  const values = valuesOf(contact), custom: Record<string, unknown> = {};
  for (const id of levelPositionFields(read.defs)) {
    const [key, ...stale] = copyKeysOf(id, read.fields), value = values.get(id) ?? null;
    if (JSON.stringify(value) !== JSON.stringify(held.custom[key] ?? null)) custom[key] = value;
    for (const old of stale) if ((held.custom[old] ?? null) !== null) custom[old] = null;
  }
  if (whole) return { write: { ...names, custom, list: JSON.stringify(withLevelPositions(JSON.parse(row.listJson) as PlayerSnapshot, next)), contact: row.copy }, changed: true };
  const moved = JSON.stringify(withLevelPositions({}, levelPositionsOf(held.snapshot))) !== JSON.stringify(withLevelPositions({}, levelPositionsOf(next)));
  return { write: { ...names, ...(moved ? { list: JSON.stringify(withLevelPositions(held.snapshot, next)) } : {}), ...(Object.keys(custom).length ? { custom } : {}) }, changed: renamed || moved || Object.keys(custom).length > 0 };
}

const HAS_COPY = "CASE WHEN json_valid(player_contacts.contact_json) THEN json_type(player_contacts.contact_json, '$.custom') = 'object' ELSE 0 END";
/**
 * Writes `GhlWrite`s (one chunk) in one UPDATE: the names, email and both copies. Per row, and only when the row's copies are older than this read: not when another read or a portal
 * save has the same time or a later one (the first write wins), nor when one landed since `seen` was read. `ghl_read_at` becomes the time of the read; `contact_copied_at` only
 * changes with a full copy. D1's `changes` is the number of rows written.
 */
export const ghlWriteStatement = (database: D1Database, json: string, now: string) =>
  database.prepare(`UPDATE player_contacts SET first_name = ${field("first")}, last_name = ${field("last")}, email = ${field("email")}, list_json = coalesce(${field("list")}, list_json),
      contact_json = CASE WHEN ${field("contact")} IS NOT NULL THEN ${field("contact")} WHEN ${field("custom")} IS NOT NULL AND ${HAS_COPY} THEN json_patch(contact_json, json_object('custom', json(${field("custom")}))) ELSE contact_json END,
      contact_copied_at = CASE WHEN ${field("contact")} IS NOT NULL THEN ?1 ELSE contact_copied_at END, ghl_read_at = ${field("readAt")}, updated_at = ?1
    FROM json_each(?2) AS j WHERE player_contacts.contact_id = ${field("id")} AND ${NEWER_READ}`).bind(now, json);
/** With no `ghl_read_at` yet (a player from the seed, or from before migration 0145) the time of the full copy stands in, so a read from before that copy is older too. */
const HELD_AT = "coalesce(player_contacts.ghl_read_at, player_contacts.contact_copied_at)";
const NEWER_READ = `player_contacts.ghl_read_at IS ${field("seen")} AND (${HELD_AT} IS NULL OR ${HELD_AT} < ${field("readAt")})`;
/** The sync's players with nothing new: only the time of the read, so an older read that is still on its way cannot put older values in their place. */
export const ghlReadStatement = (database: D1Database, json: string) =>
  database.prepare(`UPDATE player_contacts SET ghl_read_at = ${field("readAt")} FROM json_each(?1) AS j WHERE player_contacts.contact_id = ${field("id")} AND ${NEWER_READ}`).bind(json);

/** How often a write from GHL is worked out again when the row changed while GHL answered. */
const READ_TRIES = 3;
/** Every try found the row newer than what GHL answered. Nothing was written. */
const changedMeanwhile = () => new GhlError("This player was changed while GHL was being read. Try again.", 503);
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
export async function storedProfile(config: GhlConfig, database: D1Database, contactId: string, { d1Only = false }: { d1Only?: boolean } = {}): Promise<StoredProfile | undefined> {
  const [row, rows] = await Promise.all([
    database.prepare("SELECT contact_json, contact_copied_at, list_json FROM player_contacts WHERE contact_id = ?").bind(contactId).first<{ contact_json: string; contact_copied_at: string | null; list_json: string }>(),
    database.prepare("SELECT id, field_key, name, data_type FROM ghl_fields ORDER BY id").all<GhlFieldRow>().then(result => result.results),
  ]);
  const copy = row?.contact_copied_at ? parseCopy(row.contact_json) : null;
  if (!copy || !row?.contact_copied_at) return undefined;
  if (!rows.length && d1Only) return undefined;
  const [fields, defs] = rows.length ? [rows.map(fieldOfRow), undefined] : [await getContactFields(config), await getFieldDefs(config)];
  return { ...profileAs(fromCopy(copy, fields), row.list_json, defs ?? storedDefs(fields)), copiedAt: row.contact_copied_at, fields };
}
type StoredProfile = { player: GhlPlayerDetail; copiedAt: string; contact: GhlContact; fields: GhlField[] };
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
 * Refresh from GHL (plan 0084): one player's contact and the field list read live (reads only, so it runs on staging too), then `ghl_fields` and the row updated
 * from it (`ghlWrite`), in one batch; never the status, nor the level of a player with a range set in the portal. Answers the new `contact_copied_at`, or "missing" when D1 has no such
 * player or GHL has no such player-type contact (nothing written). A row that changed while GHL answered is newer, so GHL is read again. A GHL failure throws `GhlError` before
 * anything is written.
 */
export async function refreshPlayer(config: GhlConfig, database: D1Database, contactId: string, actor?: { id: string }): Promise<{ copiedAt: string } | "missing"> {
  if (!(await database.prepare("SELECT 1 AS found FROM player_contacts WHERE contact_id = ?").bind(contactId).first())) return "missing";
  for (let tries = 0; tries < READ_TRIES; tries++) {
    const found = await getPlayerContact(config, contactId);
    if (!found) return "missing";
    const held = (await heldPlayers(database, [contactId], found.defs, found.fields)).get(contactId);
    if (!held) return "missing";
    const json = JSON.stringify([ghlWrite(found, held, true).write]), now = new Date().toISOString();
    if (new TextEncoder().encode(json).length > COPY_JSON_LIMIT) throw new GhlError("This player's GHL contact is too large to copy.", 413);
    // Sync with GHL by an admin also records a `player.synced` audit row for the player's activity; it only lands when the row was rewritten.
    const audit = actor ? [database.prepare("INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json, created_at) SELECT ?, ?, 'player.synced', ?, ?, ? WHERE EXISTS (SELECT 1 FROM player_contacts WHERE contact_id = ? AND contact_copied_at = ?)")
      .bind(crypto.randomUUID(), actor.id, actor.id, JSON.stringify({ contactId }), now, contactId, now)] : [];
    const before = fieldStatements(database, found.fields, now);
    const results = await database.batch([...before, ghlWriteStatement(database, json, now), ...audit]);
    if (results[before.length].meta.changes) return { copiedAt: now };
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
  for (let tries = 0; tries < READ_TRIES; tries++) {
    const found = await getPlayerContact(config, contactId);
    if (!found) return undefined;
    const held = (await heldPlayers(database, [contactId], found.defs, found.fields)).get(contactId);
    const contact = importContact(found.contact, found.defs, found.fields), row = contactRow(contact);
    const fits = new TextEncoder().encode(JSON.stringify(contact.copy)).length <= COPY_JSON_LIMIT, copy = fits ? JSON.stringify(contact.copy) : null;
    if (!fits) console.error(JSON.stringify({ event: "player_copy_too_large", from: "new_flow_copy", count: 1 }));
    // The status: `newContactStatusSql` with the contact ID bound twice (its two registration checks), then GHL's status for a contact that is not new-flow.
    const write = held ? ghlWriteStatement(database, JSON.stringify([{ ...ghlWrite(found, held, true).write, ...(fits ? {} : { contact: undefined }) }]), now)
      : database.prepare(`INSERT INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, contact_json, contact_copied_at, added_by, created_at, updated_at, migrated_live_at, ghl_status, ghl_read_at)
          VALUES (?, ?, ?, ?, ${newContactStatusSql("?", "?")}, ?, coalesce(?, '{}'), ?, ?, ?, ?, NULL, ?, ?) ON CONFLICT (contact_id) DO NOTHING`)
        .bind(contact.contactId, row.first, row.last, row.email, contact.contactId, contact.contactId, contact.ghlStatus ?? "onboarding", row.list, copy, copy && now, NEW_FLOW_COPY_SOURCE, now, now, contact.ghlStatus, found.readAt);
    const results = await database.batch([...fieldStatements(database, found.fields, now), write]);
    if (results.at(-1)!.meta.changes) return found.contact;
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
