import { levelTier } from "./levels";
import type { LevelTier } from "./levels";

/**
 * The plan tiers from `payment_plans.playing_level` (issue #635: the fallback after the GHL tier). SQL text and a pure fold only, so the Players list and the read-only level
 * dry run (issue #844, a script) read the plan's level the same way.
 */
export const NOT_SUPERSEDED = "NOT EXISTS (SELECT 1 FROM onboarding_submissions r WHERE r.resubmitted_from = s.id)";
export const PLAN_LEVELS_SQL = `SELECT s.id, s.ghl_contact_id, p.playing_level FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id
  WHERE p.playing_level IS NOT NULL AND trim(p.playing_level) <> '' AND ${NOT_SUPERSEDED}`;
export const NEWEST = "ORDER BY s.submitted_at DESC, s.rowid DESC";

export type PlanLevelRow = { id: string; ghl_contact_id: string | null; playing_level: string };
/** Rows of `PLAN_LEVELS_SQL` newest first as tiers: per contact the newest linked plan with a tier, and per submission. Free text that names no tier is left out (issue #179). */
export function planTiersOf(rows: readonly PlanLevelRow[]): { contacts: Map<string, LevelTier>; submissions: Map<string, LevelTier> } {
  const contacts = new Map<string, LevelTier>(), submissions = new Map<string, LevelTier>();
  for (const row of rows) {
    const tier = levelTier(row.playing_level);
    if (!tier) continue;
    submissions.set(row.id, tier);
    if (row.ghl_contact_id && !contacts.has(row.ghl_contact_id)) contacts.set(row.ghl_contact_id, tier);
  }
  return { contacts, submissions };
}
