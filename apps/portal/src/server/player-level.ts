import { effectiveRange, levelRange, levelTier, playerTier } from "@/lib/levels";
import type { LevelRange, LevelTier } from "@/lib/levels";
import { playerRange, withLevel } from "@/lib/players";
import type { Player } from "@/lib/players";
import type { RowGuard } from "./ghl-copy";

/**
 * Issue #844: the level ranges admins saved (`player_level_ranges`, migration 0143). The upper end of each is also the GHL level, so the range counts only while it is still the
 * player's tier (`effectiveRange`). Issue #876: every refresh from GHL keeps that upper end as the level
 * of both copies (`mergeGhl` in lib/level-positions.ts), so only a level save in the portal ends a range. A row that does not read as a range (a name that is no tier, or from above to) counts as none.
 */
type RangeRow = { contact_id: string; level_from: string; level_to: string };
const rangeOf = (row: RangeRow | null | undefined): LevelRange | null => (row ? levelRange(row.level_from, row.level_to) : null);

/** Every saved range by contact ID, for the Players list (a few hundred rows at most). */
export async function savedLevelRanges(database: D1Database): Promise<Map<string, LevelRange>> {
  const { results } = await database.prepare("SELECT contact_id, level_from, level_to FROM player_level_ranges").all<RangeRow>();
  return new Map(results.flatMap(row => { const range = rangeOf(row); return range ? [[row.contact_id, range] as const] : []; }));
}

/** One contact's saved range, null when none. */
export async function savedLevelRange(database: D1Database, contactId: string): Promise<LevelRange | null> {
  return rangeOf(await database.prepare("SELECT contact_id, level_from, level_to FROM player_level_ranges WHERE contact_id = ?").bind(contactId).first<RangeRow>());
}

/** The row an admin's save writes, replacing the contact's earlier range. `guard`: it lands only with the save's copies. */
export const saveRangeStatement = (database: D1Database, contactId: string, range: LevelRange, actorId: string, now: string, guard: RowGuard) =>
  database.prepare(`INSERT INTO player_level_ranges (contact_id, level_from, level_to, updated_at, updated_by) SELECT ?, ?, ?, ?, ? WHERE ${guard.sql}
      ON CONFLICT(contact_id) DO UPDATE SET level_from = excluded.level_from, level_to = excluded.level_to, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .bind(contactId, range.from, range.to, now, actorId, ...guard.binds);

/**
 * The player with the range in use as its level (decision 8): `tier` is the upper end (`playerTier`), then the saved range, then the range of the GHL text the snapshot read
 * (`player.levelFrom` over `player.level`), else the single tier.
 */
export const withRangeInUse = <T extends Pick<Player, "level" | "levelFrom">>(player: T, tier: LevelTier | null, saved: LevelRange | null): T =>
  withLevel(player, effectiveRange(tier, saved, playerRange(player)));

/** Decision 8: the range in use, its upper end the GHL tier, else the plan's (`playerTier`). What the Players row and the player summary show. Null with no tier. */
export const rangeInUse = (player: Pick<Player, "level" | "levelFrom">, plan: LevelTier | null, saved: LevelRange | null): LevelRange | null =>
  playerRange(withRangeInUse(player, playerTier(player.level, plan), saved));

/**
 * What Edit player and the Shortlist card open with: the range in use, so they show what the summary shows. The plan's level alone is the one exception: it shows as a hint and is
 * not picked for the admin (#763 decision 5). A saved range that ends at the plan's level is the admin's and opens.
 */
export function openingRange(player: Pick<Player, "level" | "levelFrom">, plan: LevelTier | null, saved: LevelRange | null): LevelRange | null {
  const range = rangeInUse(player, plan, saved);
  return range && (levelTier(player.level) || saved?.to === range.to) ? range : null;
}
