import { chunkByBytes, fieldOfRow, fromCopy, parseCopy } from "@/lib/ghl-contact";
import type { GhlFieldRow } from "@/lib/ghl-contact";
import { contactRow, importContact } from "@/lib/player-import";
import { newContactStatusSql } from "@/lib/player-stage";
import { mapPlayerDetail, matchFieldDefs } from "@/lib/players";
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
/** Issue #844 (review 5): `refreshStatement` without the names and email, for the level save, so it never rolls back what Sync now wrote to them (`identityStatement`). */
export const copyStatement = (database: D1Database, json: string, now: string) =>
  database.prepare(`UPDATE player_contacts SET list_json = ${field("list")}, contact_json = ${field("contact")}, contact_copied_at = ?, updated_at = ?
    FROM json_each(?) AS j WHERE player_contacts.contact_id = ${field("id")}`).bind(now, now, json);
/** Issue #532 (decision 6): only the names and email of every player in the JSON (one sync chunk), and only where one changed, so `refreshed` counts real changes. */
export const identityStatement = (database: D1Database, json: string, now: string) =>
  database.prepare(`UPDATE player_contacts SET first_name = ${field("first")}, last_name = ${field("last")}, email = ${field("email")}, updated_at = ? FROM json_each(?) AS j
    WHERE player_contacts.contact_id = ${field("id")} AND (first_name IS NOT ${field("first")} OR last_name IS NOT ${field("last")} OR email IS NOT ${field("email")})`).bind(now, json);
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
 * like a sync refresh, in one batch; never the status. Answers the new `contact_copied_at`, or "missing" when D1 has no such player or GHL has no such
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
  const results = await database.batch([...fieldStatements(database, found.fields, now), refreshStatement(database, json, now), ...audit]);
  if (!(results.at(actor ? -2 : -1)?.meta.changes)) return "missing";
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
