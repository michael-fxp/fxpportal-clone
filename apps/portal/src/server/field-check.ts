import { fieldCheckRows } from "@/lib/field-check";
import type { FieldCheckRow } from "@/lib/field-check";
import { rowToPlayer } from "./players-store";

/** Issue #277: every player in the Players copy whose positions or passports do not map to the lists. One read of `player_contacts`; no write, no GHL call. */
export async function unmappedPlayers(database: D1Database): Promise<{ rows: FieldCheckRow[]; checked: number }> {
  const { results } = await database.prepare("SELECT contact_id, first_name, last_name, list_json, status FROM player_contacts ORDER BY first_name COLLATE NOCASE, last_name COLLATE NOCASE, contact_id")
    .all<{ contact_id: string; first_name: string; last_name: string; list_json: string; status: string }>();
  const players = results.map(row => ({ ...rowToPlayer(row), status: row.status }));
  return { rows: fieldCheckRows(players), checked: players.length };
}
