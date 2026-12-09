import { migratedLiveSql } from "@/lib/player-stage";
import { buildPreview, contactRow, importContact } from "@/lib/player-import";
import type { ApplyRequest, ExistingPlayer, ImportContact, ImportPreview, LarkInput } from "@/lib/player-import";
import type { GhlField } from "@/lib/players";
import { getAuth } from "./auth";
import { GhlError, readPlayerContacts } from "./ghl";
import type { GhlConfig } from "./ghl";
import { copyStatement, fieldStatements, writeChunks } from "./ghl-copy";
import { accountsAfterImport } from "./player-accounts";
import type { AccountDeps, AccountReport } from "./player-accounts";
import { workflowDenied } from "./player-workflow";
import { requireSameOrigin } from "./security";
import { assignMissingNumbers } from "./player-numbers";

/**
 * The manual import (plan 0083, PR A): the seed gate (decision 2), the GHL read, the stateless preview and the apply as one `db.batch` of set-based statements over
 * one JSON parameter, so the statement count does not grow with the rows and D1's 100-parameter limit never applies. The pure rules are in src/lib/player-import.ts.
 */
export class ImportError extends Error { constructor(message: string, readonly status: number) { super(message); } }

const DENIED = "The GHL token cannot read contacts, so nothing was imported. Check the token's contact permissions.";
const NOT_SEEDED = "Run the seed first: upload the Lark sheet.";
const SEEDED = "The seed was already applied, so the Lark sheet is not read again.";
/** The seed marker's primary key refused this seed: another one was applied at the same moment, and this batch rolled back whole. */
export const SEED_RACE = "Another admin applied the seed at the same moment, so this one wrote nothing. Reload the page.";

export type SeedState = { appliedAt: string; appliedBy: string } | null;

/** Who applied the seed and when, or null before the seed. A primary-key lookup. */
export async function seedState(database: D1Database): Promise<SeedState> {
  const row = await database.prepare("SELECT s.applied_at, coalesce(nullif(a.name, ''), a.email, 'a removed account') AS applied_by FROM player_seed s LEFT JOIN account a ON a.id = s.applied_by WHERE s.id = 1")
    .first<{ applied_at: string; applied_by: string }>();
  return row ? { appliedAt: row.applied_at, appliedBy: row.applied_by } : null;
}

/** Before the seed only a seed may run; after it, never one (decision 2). Preview and apply both check. */
async function checkSeedGate(database: D1Database, seed: boolean) {
  const state = await seedState(database);
  if (!state && !seed) throw new ImportError(NOT_SEEDED, 409);
  if (state && seed) throw new ImportError(SEEDED, 409);
}

/** A GHL refusal of the token is a configuration problem (503), not "no such contact". */
export function deniedAs503(error: unknown): unknown {
  return error instanceof GhlError && (error.upstream === 401 || error.upstream === 403) ? new GhlError(DENIED, 503, error.upstream) : error;
}

/** Every player-type contact in GHL, mapped for the import, and the field list. A read with fewer distinct ids than GHL's total is refused (503). */
async function readContacts(config: GhlConfig): Promise<{ contacts: ImportContact[]; fields: GhlField[] }> {
  try { const { contacts, defs, fields } = await readPlayerContacts(config); return { contacts: contacts.map(contact => importContact(contact, defs, fields)), fields }; }
  catch (error) { throw deniedAs503(error); }
}

/** Every player row: a few hundred, read whole and joined in memory (no IN list over the parameter limit). */
async function existingPlayers(database: D1Database): Promise<ExistingPlayer[]> {
  const { results } = await database.prepare("SELECT contact_id, first_name, last_name, email, status, list_json, contact_json FROM player_contacts")
    .all<{ contact_id: string; first_name: string; last_name: string; email: string; status: ExistingPlayer["status"]; list_json: string; contact_json: string }>();
  return results.map(row => ({ contactId: row.contact_id, firstName: row.first_name, lastName: row.last_name, email: row.email, status: row.status, listJson: row.list_json, contactJson: row.contact_json }));
}

/** The preview: nothing is written. `lark` is given for the seed only. */
export async function previewImport(config: GhlConfig, database: D1Database, lark?: LarkInput): Promise<ImportPreview> {
  await checkSeedGate(database, !!lark);
  const { contacts } = await readContacts(config);
  return buildPreview(contacts, await existingPlayers(database), lark);
}

/** The most the rows of one apply may take as JSON (bytes): about 1.8 MB, under D1's 2 MB limit for one value. */
export const APPLY_JSON_LIMIT = 1_800_000;

/** `copied` of `copyTotal` rows got their GHL copy (plan 0084); fewer when a copy chunk failed, and Sync now fills the rest. */
export type ApplyReport = { applyId: string; added: number; refreshed: number; alreadyAdded: string[]; skipped: number; copied: number; copyTotal: number } & Partial<AccountReport>;

/** The pause reason of a paused player an import adds (decision 13). */
export const importReason = (seed: boolean) => (seed ? "Imported (Lark)" : "Imported (GHL)");

/**
 * Writes what the admin confirmed, as one transaction: (1) the seed marker, seed only, with no ON CONFLICT, so a second seed rolls back whole; (2) the new rows,
 * ON CONFLICT DO NOTHING, so a row someone else added since the preview keeps its status; (3) the refresh of names, email and list columns, never the status;
 * (4) and (5) the pause opened or closed for the rows this apply added; (6) one audit row whose counts and ids are computed in SQL.
 * Then (plan 0084, decision 6) `ghl_fields`, and the GHL copy of every added or refreshed row in byte-bounded, idempotent chunks after that transaction: a failed chunk
 * leaves the rows without a copy (Player Detail reads GHL live for them) and the report says how many were copied.
 */
export async function applyImport(config: GhlConfig, database: D1Database, actor: { id: string }, request: ApplyRequest, accounts?: AccountDeps): Promise<ApplyReport> {
  const newIds = request.newRows.map(row => row.contactId);
  if (new Set([...newIds, ...request.refreshIds]).size !== newIds.length + request.refreshIds.length) throw new ImportError("A contact can be added or refreshed, not both.", 400);
  await checkSeedGate(database, request.seed);
  const read = await readContacts(config), fresh = new Map(read.contacts.map(contact => [contact.contactId, contact]));
  if ([...newIds, ...request.refreshIds].some(id => !fresh.has(id))) throw new ImportError("A selected contact is no longer in GHL. Preview again.", 409);
  const applyId = crypto.randomUUID(), now = new Date().toISOString();
  // Issue #502: `ghl` is GHL's own status (the tab the GHL rule gives it), kept as `ghl_status` so the sync copies only later GHL changes; `status` is the one chosen here.
  const newJson = JSON.stringify(request.newRows.map(row => ({ ...contactRow(fresh.get(row.contactId)!), status: row.status, ghl: fresh.get(row.contactId)!.ghlStatus })));
  const refreshJson = JSON.stringify(request.refreshIds.map(id => contactRow(fresh.get(id)!)));
  // The rows go to D1 as bound JSON parameters; stay well under D1's 2 MB limit for a value, and say so plainly rather than fail inside the batch.
  if (new TextEncoder().encode(newJson).length + new TextEncoder().encode(refreshJson).length > APPLY_JSON_LIMIT) throw new ImportError("This import is too large to write at once. Include fewer rows, confirm, then run the import again for the rest.", 413);
  const field = (name: string) => `json_extract(j.value, '$.${name}')`;
  const statements = [
    ...(request.seed ? [database.prepare("INSERT INTO player_seed (id, apply_id, applied_by, applied_at) VALUES (1, ?, ?, ?)").bind(applyId, actor.id, now)] : []),
    // SQLite needs the WHERE before an upsert on a SELECT.
    // Issue #487, widened by #502: a contact added with any status (no new-flow registration) is a migrated live player.
    database.prepare(`INSERT INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at, migrated_live_at, ghl_status)
      SELECT ${field("id")}, ${field("first")}, ${field("last")}, ${field("email")}, ${field("status")}, ${field("list")}, ?, ?, ?, ${migratedLiveSql(field("status"), field("id"))}, ${field("ghl")} FROM json_each(?) AS j WHERE true
      ON CONFLICT (contact_id) DO NOTHING RETURNING contact_id`).bind(applyId, now, now, now, newJson),
    database.prepare(`UPDATE player_contacts SET first_name = ${field("first")}, last_name = ${field("last")}, email = ${field("email")}, list_json = ${field("list")}, updated_at = ?
      FROM json_each(?) AS j WHERE player_contacts.contact_id = ${field("id")}`).bind(now, refreshJson),
    database.prepare(`INSERT INTO player_pause (id, contact_id, reason, started_at, actor_user_id) SELECT lower(hex(randomblob(16))), contact_id, ?, ?, ? FROM player_contacts
      WHERE added_by = ? AND status = 'paused' ON CONFLICT (contact_id) WHERE resumed_at IS NULL DO NOTHING`).bind(importReason(request.seed), now, actor.id, applyId),
    database.prepare(`UPDATE player_pause SET resumed_at = ?, resumed_by_user_id = ? WHERE resumed_at IS NULL
      AND contact_id IN (SELECT contact_id FROM player_contacts WHERE added_by = ? AND status <> 'paused')`).bind(now, actor.id, applyId),
    // audit_events is keyed by account; a player is not one, so the admin is both actor and affected account (as player-workflow.ts does).
    database.prepare(`INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json) VALUES (?, ?, ?, ?, json_object('applyId', ?,
      'added', (SELECT count(*) FROM player_contacts WHERE added_by = ?), 'addedIds', json((SELECT json_group_array(contact_id) FROM player_contacts WHERE added_by = ?)),
      'refreshed', (SELECT count(*) FROM player_contacts p, json_each(?) AS j WHERE p.contact_id = ${field("id")}), 'requestedNew', ?))`)
      .bind(crypto.randomUUID(), actor.id, request.seed ? "players.seed" : "players.import", actor.id, applyId, applyId, applyId, refreshJson, request.newRows.length),
    // Issue #297: a contact added Active, Paused or Completed gets its permanent player number.
    assignMissingNumbers(database, actor.id, now),
  ];
  let results: D1Result[];
  try { results = await database.batch(statements); }
  catch (error) {
    if (request.seed && /player_seed/.test(String((error as Error)?.message ?? error))) throw new ImportError(SEED_RACE, 409);
    console.error(JSON.stringify({ event: "player_import_apply_failed", seed: request.seed }));
    throw new ImportError("The import could not be written, so nothing was changed. Try again.", 500);
  }
  const offset = request.seed ? 1 : 0, added = new Set((results[offset].results as { contact_id: string }[]).map(row => row.contact_id));
  const copies = await writeCopies(database, read.fields, [...newIds, ...request.refreshIds].map(id => fresh.get(id)!), now);
  // Plan 0097, issue #486: the players this apply added get a password-less invited account after the commit, and no email; a failure there never undoes the import.
  const accountReport = accounts ? await accountsAfterImport(accounts, actor, [...added]) : {};
  return {
    ...accountReport,
    applyId, added: added.size, refreshed: results[offset + 1].meta.changes ?? 0, alreadyAdded: newIds.filter(id => !added.has(id)),
    skipped: [...fresh.keys()].filter(id => !newIds.includes(id) && !request.refreshIds.includes(id)).length, copied: copies.written, copyTotal: copies.total,
  };
}

/** `ghl_fields`, then the copies in chunks. A failure here never undoes the committed rows; it is counted (`copied` below `copyTotal`). */
async function writeCopies(database: D1Database, fields: readonly GhlField[], contacts: readonly ImportContact[], now: string) {
  if (!contacts.length) return { written: 0, total: 0 };
  try { const statements = fieldStatements(database, fields, now); if (statements.length) await database.batch(statements); }
  catch { console.error(JSON.stringify({ event: "player_import_fields_failed" })); }
  const items = contacts.map(contact => ({ id: contact.contactId, contact: contact.copy }));
  const result = await writeChunks(database, items, json => copyStatement(database, json, now), "player_import_copy");
  return { written: result.written, total: result.total };
}

/**
 * The admin behind an import request: same origin on writes (403), a session (401) and an active admin (403). Staging runs imports too (plan 0083 owner decision 3:
 * the Players tables may hold real data there). Throws the Response to send.
 */
export async function importAdmin(request: Request, write = true): Promise<{ id: string }> {
  if (write) requireSameOrigin(request);
  const current = await (await getAuth()).api.getSession({ headers: request.headers });
  const denied = workflowDenied(current?.user);
  if (denied) throw denied;
  return current!.user;
}

/** The answer for a failure: known errors with their own short message, anything else logged by event name only and answered generically. */
export function importFailure(error: unknown, event: string, fallback: string): Response {
  if (error instanceof Response) return error;
  const known = deniedAs503(error);
  if (known instanceof ImportError || known instanceof GhlError) return Response.json({ error: known.message }, { status: known.status, headers: { "cache-control": "no-store" } });
  console.error(JSON.stringify({ event }));
  return Response.json({ error: fallback }, { status: 500, headers: { "cache-control": "no-store" } });
}
