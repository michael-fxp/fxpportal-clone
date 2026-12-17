import { playerTier } from "@/lib/levels";
import type { LevelTier } from "@/lib/levels";

/**
 * Issue #635: a player account's tier for matching and the Homes, by `playerTier` (the GHL tier first, then the plan's). The GHL tier is the stored level of the account's
 * contact copy (`player_contacts.list_json.level`): the newest linked submission's contact, else the login's link (`player_account_contacts`), as `ownContactId` finds it.
 * `planLevel` is the caller's newest plan's `playing_level` (`JOURNEY_PLAN_SQL`). A failed read is logged by event name and leaves the plan's tier.
 */
const GHL_LEVEL_SQL = `SELECT CASE WHEN json_valid(c.list_json) THEN json_extract(c.list_json, '$.level') END AS level FROM player_contacts c
  WHERE c.contact_id = COALESCE((SELECT s.ghl_contact_id FROM onboarding_submissions s WHERE s.player_account_id = ?1 AND s.ghl_contact_id IS NOT NULL ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1),
    (SELECT l.contact_id FROM player_account_contacts l WHERE l.account_id = ?1))`;

export async function accountTier(database: D1Database, accountId: string, planLevel: string | null | undefined): Promise<LevelTier | null> {
  const ghl = await database.prepare(GHL_LEVEL_SQL).bind(accountId).first<{ level: string | null }>()
    .catch(() => { console.error(JSON.stringify({ event: "player_tier_read_failed" })); return null; });
  return playerTier(ghl?.level, planLevel);
}
