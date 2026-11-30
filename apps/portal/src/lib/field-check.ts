import { normalizePassports, normalizePositions } from "./field-lists";
import { tabLabels } from "./players";
import type { PlayerTab } from "./players";

/**
 * Issue #277: the one-off admin report of existing players whose stored positions or passports do not map to the fixed lists (lib/field-lists.ts), so staff can fix them
 * in Edit player. Pure: the server reads the Players copy (`player_contacts`) and this decides what to list. It reads only; nothing is rewritten.
 */
export type FieldCheckInput = { id: string; name: string; status: string; positions: readonly string[]; passportCountry: readonly string[] };
export type FieldCheckRow = { id: string; name: string; list: string; positions: string[]; passports: string[] };

/** The answers of one player that are not on the lists (as stored), or null when everything maps. Empty values are fine: there is nothing to fix. */
export function unmappedOf(player: Pick<FieldCheckInput, "positions" | "passportCountry">): { positions: string[]; passports: string[] } | null {
  const positions = normalizePositions(player.positions).unknown, passports = normalizePassports(player.passportCountry).unknown;
  return positions.length || passports.length ? { positions, passports } : null;
}

/** The players to fix, in the order given (the server sorts by name), with the list (tab) they are in. */
export function fieldCheckRows(players: readonly FieldCheckInput[]): FieldCheckRow[] {
  return players.flatMap(player => {
    const unmapped = unmappedOf(player);
    return unmapped ? [{ id: player.id, name: player.name, list: tabLabels[player.status as PlayerTab] ?? player.status, ...unmapped }] : [];
  });
}
