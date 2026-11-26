import { NO_PLAYER_NUMBER, SHEET_ROW_ERROR, SHEET_ROW_TAKEN, parseSheetRow } from "@/lib/player-id";

/**
 * Issue #297: permanent player numbers (migration 0075, owner decision 26 Nov 2026). Every contact in Active, Paused or Completed gets the next number, in activation order:
 * the first `player.activate` audit event, else the time the row was added (an import or sync can add a player already active); ties by the account's creation, then the
 * contact ID. Migration 0075 numbered the players already activated with the same rule; keep `ASSIGN_NUMBERS_SQL` and the migration's statement in step.
 *
 * Race-safe and idempotent: one INSERT ... SELECT claims every missing number at once (D1 runs a statement whole, and one write at a time), the numbering starts after the
 * highest number, `player_number` is UNIQUE, and ON CONFLICT DO NOTHING makes a rerun change nothing. Numbers are never updated or deleted, so nobody is renumbered.
 * The statement goes in the same batch as every write that puts a contact into Active, Paused or Completed (the workflow, the sync's add, the imports), so a failed number never
 * fails the activation and a missed one is picked up by the next run.
 */
const ACTIVATED_AT = `COALESCE((SELECT e.created_at FROM audit_events e WHERE e.action = 'player.activate' AND json_valid(e.metadata_json) AND json_extract(e.metadata_json, '$.contactId') = c.contact_id
      ORDER BY julianday(e.created_at) LIMIT 1), c.created_at)`;
const CREATED_KEY = `COALESCE((SELECT a.createdAt FROM player_account_contacts l JOIN account a ON a.id = l.account_id WHERE l.contact_id = c.contact_id),
      (SELECT a.createdAt FROM onboarding_submissions s JOIN account a ON a.id = s.player_account_id WHERE s.ghl_contact_id = c.contact_id ORDER BY s.submitted_at LIMIT 1), c.created_at)`;
export const ASSIGN_NUMBERS_SQL = `INSERT INTO player_numbers (contact_id, player_number, program_start, assigned_at, assigned_by)
SELECT contact_id, (SELECT COALESCE(MAX(player_number), 0) FROM player_numbers) + ROW_NUMBER() OVER (ORDER BY julianday(activated_at), julianday(created_key), contact_id),
  COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', activated_at), activated_at, ?1), ?1, ?2
FROM (
  SELECT c.contact_id, ${ACTIVATED_AT} AS activated_at, ${CREATED_KEY} AS created_key
  FROM player_contacts c
  WHERE c.status IN ('active', 'paused', 'completed') AND NOT EXISTS (SELECT 1 FROM player_numbers n WHERE n.contact_id = c.contact_id)
) WHERE true
ON CONFLICT DO NOTHING`;

/** The statement for a batch: numbers every activated contact that has none. `by` is the acting account or the run's source (`sync`, `import`). */
export const assignMissingNumbers = (database: D1Database, by: string, now = new Date().toISOString()) => database.prepare(ASSIGN_NUMBERS_SQL).bind(now, by);

export type PlayerNumber = { contactId: string; playerNumber: number; sheetRow: number | null; programStart: string };
type Row = { contact_id: string; player_number: number; sheet_row: number | null; program_start: string };
const toNumber = (row: Row): PlayerNumber => ({ contactId: row.contact_id, playerNumber: row.player_number, sheetRow: row.sheet_row, programStart: row.program_start });

/** One contact's number, or null before activation. */
export async function readPlayerNumber(database: D1Database, contactId: string): Promise<PlayerNumber | null> {
  const row = await database.prepare("SELECT contact_id, player_number, sheet_row, program_start FROM player_numbers WHERE contact_id = ?").bind(contactId).first<Row>();
  return row ? toNumber(row) : null;
}

/** Numbers for a page of contacts, by contact ID (for the Players table, issue #153). Bound as one JSON value, so any page size fits D1's parameter limit. */
export async function playerNumbersFor(database: D1Database, contactIds: readonly string[]): Promise<Record<string, PlayerNumber>> {
  if (!contactIds.length) return {};
  const { results } = await database.prepare("SELECT contact_id, player_number, sheet_row, program_start FROM player_numbers WHERE contact_id IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(contactIds)).all<Row>();
  return Object.fromEntries(results.map(row => [row.contact_id, toNumber(row)]));
}

/** Sets or changes the Onboarding Sheet row (it cannot be cleared). 404 without a number; 409 when another player has the row. Logged to `audit_events` (`player.sheet_row`). */
export type SheetRowResult = { ok: true; sheetRow: number } | { ok: false; status: 400 | 404 | 409; error: string };
export async function setSheetRow(deps: { database: D1Database; now?: () => number }, actor: { id: string }, contactId: string, body: unknown): Promise<SheetRowResult> {
  const sheetRow = parseSheetRow((body as { sheetRow?: unknown } | null | undefined)?.sheetRow);
  if (sheetRow === null) return { ok: false, status: 400, error: SHEET_ROW_ERROR };
  const database = deps.database, current = await readPlayerNumber(database, contactId);
  if (!current) return { ok: false, status: 404, error: NO_PLAYER_NUMBER };
  if (current.sheetRow === sheetRow) return { ok: true, sheetRow };
  try {
    const results = await database.batch([
      database.prepare("UPDATE player_numbers SET sheet_row = ? WHERE contact_id = ?").bind(sheetRow, contactId),
      database.prepare("INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json) SELECT ?, ?, 'player.sheet_row', ?, ? WHERE EXISTS (SELECT 1 FROM player_numbers WHERE contact_id = ? AND sheet_row = ?)")
        .bind(crypto.randomUUID(), actor.id, actor.id, JSON.stringify({ contactId, from: current.sheetRow, to: sheetRow }), contactId, sheetRow),
    ]);
    return results[0].meta.changes ? { ok: true, sheetRow } : { ok: false, status: 404, error: NO_PLAYER_NUMBER };
  } catch (error) {
    if (/UNIQUE/i.test(String((error as Error)?.message ?? error))) return { ok: false, status: 409, error: SHEET_ROW_TAKEN };
    throw error;
  }
}

