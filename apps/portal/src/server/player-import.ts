import { migratedLiveSql } from "@/lib/player-stage";
import { fieldOfRow } from "@/lib/ghl-contact";
import type { GhlFieldRow } from "@/lib/ghl-contact";
import { buildPreview, contactRow, isWritable, sheetContactCopy } from "@/lib/player-import";
import type { ImportContact, ImportPreview, LarkInput, PlayerStatus } from "@/lib/player-import";
import { matchFieldDefs } from "@/lib/players";
import type { GhlField } from "@/lib/players";
import { checkColumns, mapHeaders, problemText } from "@/lib/sheet-profile";
import { getAuth } from "./auth";
import { fieldsReadAt, getContactFields, GhlError } from "./ghl";
import type { GhlConfig } from "./ghl";
import { fieldStatements } from "./ghl-copy";
import { accountsAfterImport } from "./player-accounts";
import type { AccountDeps, AccountReport } from "./player-accounts";
import { workflowDenied } from "./player-workflow";
import { requireSameOrigin } from "./security";
import { assignMissingNumbers } from "./player-numbers";

/**
 * The seed (plan 0083; issue #532): the seed gate (decision 2), the stateless preview from the workbook only (Sheet1 and the status tabs; no GHL read for player data),
 * and the apply as one `db.batch` of set-based statements over one JSON parameter, so the statement count does not grow with the rows and D1's 100-parameter limit
 * never applies. The pure rules are in src/lib/player-import.ts and src/lib/sheet-profile.ts. After the seed, players come in through Import by email only.
 */
export class ImportError extends Error { constructor(message: string, readonly status: number) { super(message); } }

const DENIED = "The GHL token cannot read contacts, so nothing was imported. Check the token's contact permissions.";
const SEEDED = "The seed was already applied, so the sheet is not read again. Add later players with Import by email.";
/** The seed marker's primary key refused this seed: another one was applied at the same moment, and this batch rolled back whole. */
export const SEED_RACE = "Another admin applied the seed at the same moment, so this one wrote nothing. Reload the page.";

/** What Confirm sends (issue #532): the sheet again and the ticked contact IDs. */
export type ApplyRequest = { lark: LarkInput; contactIds: string[] };

export type SeedState = { appliedAt: string; appliedBy: string } | null;

/** Who applied the seed and when, or null before the seed. A primary-key lookup. */
export async function seedState(database: D1Database): Promise<SeedState> {
  const row = await database.prepare("SELECT s.applied_at, coalesce(nullif(a.name, ''), a.email, 'a removed account') AS applied_by FROM player_seed s LEFT JOIN account a ON a.id = s.applied_by WHERE s.id = 1")
    .first<{ applied_at: string; applied_by: string }>();
  return row ? { appliedAt: row.applied_at, appliedBy: row.applied_by } : null;
}

/** The seed runs once (decision 2; issue #532 decision 3): after it the preview and the apply are refused. Preview and apply both check. */
async function checkSeedGate(database: D1Database) {
  if (await seedState(database)) throw new ImportError(SEEDED, 409);
}

/** A GHL refusal of the token is a configuration problem (503), not "no such contact". */
export function deniedAs503(error: unknown): unknown {
  return error instanceof GhlError && (error.upstream === 401 || error.upstream === 403) ? new GhlError(DENIED, 503, error.upstream) : error;
}

/**
 * The GHL field list the headers map to (issue #532): `ghl_fields` in D1, or, while that is empty (before the first sync), the field list read from GHL. Only field
 * names and keys are read; no player data comes from GHL. `live` says the list was read, so the apply stores it.
 */
async function seedFields(config: GhlConfig, database: D1Database): Promise<{ fields: GhlField[]; live: boolean }> {
  const rows = (await database.prepare("SELECT id, field_key, name, data_type FROM ghl_fields ORDER BY id").all<GhlFieldRow>()).results;
  if (rows.length) return { fields: rows.map(fieldOfRow), live: false };
  try { return { fields: await getContactFields(config), live: true }; } catch (error) { throw deniedAs503(error); }
}

/** The status of every contact that is a player already. A few hundred rows, read whole. */
async function existingStatuses(database: D1Database): Promise<Map<string, PlayerStatus>> {
  const { results } = await database.prepare("SELECT contact_id, status FROM player_contacts").all<{ contact_id: string; status: PlayerStatus }>();
  return new Map(results.map(row => [row.contact_id, row.status]));
}

/**
 * Sheet1 checked again on the server (decision 5; the browser's check is a convenience): every column's values against its type, and a contact ID once only.
 * A failing column refuses the file (422) with each column named, before anything is read or written.
 */
function checkSheet(lark: LarkInput) {
  const problems = checkColumns(lark.headers, lark.sheet1.map(contact => ({ values: { ...contact.values, "Contact Id": contact.contactId } })));
  if (problems.length) throw new ImportError(`The sheet can't be used: ${problems.map(problemText).join(" ")}`, 422);
  if (new Set(lark.sheet1.map(contact => contact.contactId)).size !== lark.sheet1.length) throw new ImportError("The sheet can't be used: a contact ID appears twice in Sheet1.", 422);
}

/** Everything the preview and the apply read: Sheet1 as GHL-shaped contacts (no GHL read for player data), the header map, the field list and D1's players. */
async function seedInputs(config: GhlConfig, database: D1Database, lark: LarkInput) {
  checkSheet(lark);
  const { fields, live } = await seedFields(config, database), defs = matchFieldDefs(fields), headers = mapHeaders(lark.headers, fields);
  const contacts = new Map(lark.sheet1.map(row => [row.contactId, sheetContactCopy(row, headers, fields, defs, config.contactType)]));
  const people = new Map([...contacts.values()].map(contact => [contact.contactId, { contactId: contact.contactId, name: contact.name, email: contact.email }]));
  const preview = buildPreview(lark, people, await existingStatuses(database), headers.unmapped);
  return { contacts, fields, live, preview };
}

/** The seed preview (issue #532): Sheet1 and the status tabs only, D1 for who is a player already. Nothing is written. */
export async function previewImport(config: GhlConfig, database: D1Database, lark: LarkInput): Promise<ImportPreview> {
  await checkSeedGate(database);
  return (await seedInputs(config, database, lark)).preview;
}

/** The most the rows of one apply may take as JSON (bytes): about 1.8 MB, under D1's 2 MB limit for one value. */
export const APPLY_JSON_LIMIT = 1_800_000;

export type ApplyReport = { applyId: string; added: number; alreadyAdded: string[]; skipped: number } & Partial<AccountReport>;

/** The pause reason of a paused player the seed adds (issue #532 mapping). */
export const SEED_PAUSE_REASON = "Imported (sheet)";

/** One player the seed writes: the contact built from Sheet1, its status and VSL only mark from the tabs, and the tab's detail note. */
export type SeedItem = { contact: ImportContact; status: PlayerStatus; vslOnly: boolean; details?: string };

/**
 * The seed's write (issue #532), as one transaction: (1) the seed marker with no ON CONFLICT, so a second seed rolls back whole; (2) `ghl_fields` when the field list
 * was read live; (3) the new rows with their names, email, status, VSL only mark, `contact_json` (the sheet's contact copy), `list_json` (its snapshot plus the tab's
 * detail note) and `ghl_status` (the GHL rule over the sheet's Tags and Program Status, the sync's baseline), ON CONFLICT DO NOTHING; (4) and (5) the pause opened
 * (reason "Imported (sheet)") or closed for the rows this seed added; (6) one audit row; (7) player numbers. Then the invited accounts, which never undo the seed.
 * Exported for tests that seed fixtures; the route goes through `applyImport`.
 */
export async function writeSeed(database: D1Database, actor: { id: string }, items: readonly SeedItem[], options: { fields?: readonly GhlField[]; accounts?: AccountDeps } = {}): Promise<ApplyReport> {
  const applyId = crypto.randomUUID(), now = new Date().toISOString();
  const rows = items.map(({ contact, status, vslOnly, details }) => {
    const list = details ? JSON.stringify({ ...(JSON.parse(contact.listJson) as object), details }) : contact.listJson;
    return { ...contactRow(contact), list, status, vsl: vslOnly ? 1 : 0, ghl: contact.ghlStatus, contact: JSON.stringify(contact.copy) };
  });
  const json = JSON.stringify(rows);
  // The rows go to D1 as one bound JSON parameter; stay well under D1's 2 MB limit for a value, and say so plainly rather than fail inside the batch.
  if (new TextEncoder().encode(json).length > APPLY_JSON_LIMIT) throw new ImportError("This seed is too large to write at once. Include fewer rows.", 413);
  const field = (name: string) => `json_extract(j.value, '$.${name}')`, fields = options.fields ? fieldStatements(database, options.fields, fieldsReadAt(options.fields) ?? now, now) : [];
  const statements = [
    database.prepare("INSERT INTO player_seed (id, apply_id, applied_by, applied_at) VALUES (1, ?, ?, ?)").bind(applyId, actor.id, now),
    ...fields,
    // SQLite needs the WHERE before an upsert on a SELECT. Issue #487, widened by #502: a contact added with any status (no new-flow registration) is a migrated live player.
    database.prepare(`INSERT INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, contact_json, contact_copied_at, added_by, created_at, updated_at, migrated_live_at, ghl_status, vsl_only)
      SELECT ${field("id")}, ${field("first")}, ${field("last")}, ${field("email")}, ${field("status")}, ${field("list")}, ${field("contact")}, ?, ?, ?, ?, ${migratedLiveSql(field("status"), field("id"))}, ${field("ghl")}, ${field("vsl")}
      FROM json_each(?) AS j WHERE true ON CONFLICT (contact_id) DO NOTHING RETURNING contact_id`).bind(now, applyId, now, now, now, json),
    database.prepare(`INSERT INTO player_pause (id, contact_id, reason, started_at, actor_user_id) SELECT lower(hex(randomblob(16))), contact_id, ?, ?, ? FROM player_contacts
      WHERE added_by = ? AND status = 'paused' ON CONFLICT (contact_id) WHERE resumed_at IS NULL DO NOTHING`).bind(SEED_PAUSE_REASON, now, actor.id, applyId),
    database.prepare(`UPDATE player_pause SET resumed_at = ?, resumed_by_user_id = ? WHERE resumed_at IS NULL
      AND contact_id IN (SELECT contact_id FROM player_contacts WHERE added_by = ? AND status <> 'paused')`).bind(now, actor.id, applyId),
    // audit_events is keyed by account; a player is not one, so the admin is both actor and affected account (as player-workflow.ts does).
    database.prepare(`INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json) VALUES (?, ?, 'players.seed', ?, json_object('applyId', ?, 'source', 'sheet',
      'added', (SELECT count(*) FROM player_contacts WHERE added_by = ?), 'addedIds', json((SELECT json_group_array(contact_id) FROM player_contacts WHERE added_by = ?)),
      'vslOnly', (SELECT count(*) FROM player_contacts WHERE added_by = ? AND vsl_only = 1), 'requested', ?))`)
      .bind(crypto.randomUUID(), actor.id, actor.id, applyId, applyId, applyId, applyId, items.length),
    // Issue #297: a contact added Active, Paused or Completed gets its permanent player number.
    assignMissingNumbers(database, actor.id, now),
  ];
  let results: D1Result[];
  try { results = await database.batch(statements); }
  catch (error) {
    if (/player_seed/.test(String((error as Error)?.message ?? error))) throw new ImportError(SEED_RACE, 409);
    console.error(JSON.stringify({ event: "player_import_apply_failed", seed: true }));
    throw new ImportError("The seed could not be written, so nothing was changed. Try again.", 500);
  }
  const added = new Set((results[1 + fields.length].results as { contact_id: string }[]).map(row => row.contact_id));
  // Plan 0097, issue #486: the players this seed added get a password-less invited account after the commit, and no email; a failure there never undoes the seed.
  const accountReport = options.accounts ? await accountsAfterImport(options.accounts, actor, [...added]) : {};
  return { ...accountReport, applyId, added: added.size, alreadyAdded: items.map(item => item.contact.contactId).filter(id => !added.has(id)), skipped: 0 };
}

/**
 * Applies the seed the admin confirmed (issue #532): the sheet is checked and read again (the preview is stateless), and each ticked contact ID must be a row the
 * preview can write (409 otherwise: preview again). Status and VSL only come from the tabs, never from the browser.
 */
export async function applyImport(config: GhlConfig, database: D1Database, actor: { id: string }, request: ApplyRequest, accounts?: AccountDeps): Promise<ApplyReport> {
  if (new Set(request.contactIds).size !== request.contactIds.length) throw new ImportError("A contact can be added once.", 400);
  await checkSeedGate(database);
  const { contacts, fields, live, preview } = await seedInputs(config, database, request.lark);
  const rows = new Map(preview.rows.filter(isWritable).map(row => [row.contactId, row]));
  if (request.contactIds.some(id => !rows.has(id))) throw new ImportError("A ticked contact can no longer be added. Preview again.", 409);
  const items = request.contactIds.map(id => { const row = rows.get(id)!; return { contact: contacts.get(id)!, status: row.status, vslOnly: row.vslOnly, ...(row.lark.details ? { details: row.lark.details } : {}) }; });
  const report = await writeSeed(database, actor, items, { ...(live ? { fields } : {}), accounts });
  return { ...report, skipped: preview.rows.filter(isWritable).length - request.contactIds.length };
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
