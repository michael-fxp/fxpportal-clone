import { lastWindow, nextWindowMessage, nextWindowOffer } from "@/lib/next-window";
import type { NextWindowOffer, NextWindowSettings, PlacedSetting } from "@/lib/next-window";
import { positionName } from "@/lib/player-detail";
import { utcDay } from "@/lib/player-windows";
import { accountCompleted } from "./migrated-access";
import { accountTier } from "./player-tier";
import { planProfile } from "./unpaid-home";

/**
 * Issue #794 (epic #787): the reads of a completed player's next window (`player_next_window`, migration 0135): the offer the player sees, the message their button starts and what
 * the admin's card shows. The admin's write is in next-window-admin.ts, so the player pages do not load it.
 */

type Row = { placed: PlacedSetting | null; price_minor: number | null; stage: number | null };
const readRow = async (database: D1Database, accountId: string): Promise<{ settings: NextWindowSettings; stage: number }> => {
  const row = await database.prepare(`SELECT n.placed, n.price_minor, s.stage FROM (SELECT ?1 AS id) a LEFT JOIN player_next_window n ON n.account_id = a.id LEFT JOIN player_stages s ON s.account_id = a.id`)
    .bind(accountId).first<Row>();
  return { settings: { placed: row?.placed ?? "stage", priceMinor: row?.price_minor ?? null }, stage: row?.stage ?? 1 };
};

/** THE next-window offer of a player account, completed or not: `priceMinor` is their own price, else the default when placed, else null. A failed read throws. */
export async function playerNextWindow(database: D1Database, accountId: string): Promise<NextWindowOffer> {
  const { settings, stage } = await readRow(database, accountId);
  return nextWindowOffer(settings, stage);
}

type PlanRow = { playing_level: string | null; profile_json: string | null; package: string; windows: string; window1: string | null; window2_months: number | null; preferred_window: string | null };
const PAID_PLAN_SQL = `SELECT p.playing_level, p.profile_json, p.package, p.windows, pp.window1, pp.window2_months, w.preferred_window
  FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id LEFT JOIN plan_pathway pp ON pp.submission_id = s.id LEFT JOIN player_windows w ON w.submission_id = s.id
  WHERE s.player_account_id = ? AND s.purged_at IS NULL AND p.funds_received_at IS NOT NULL ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1`;

/** The message a completed player's button starts, or null when the player is not completed. `positions` are the player record's; without any, the plan's. */
export async function nextWindowDraft(deps: { database: D1Database; now?: () => number }, player: { id: string; name: string }, positions: readonly string[]): Promise<string | null> {
  const { database } = deps;
  if (!await accountCompleted(database, player.id)) return null;
  const [offer, plan] = await Promise.all([playerNextWindow(database, player.id), database.prepare(PAID_PLAN_SQL).bind(player.id).first<PlanRow>()]);
  const level = await accountTier(database, player.id, plan?.playing_level);
  return nextWindowMessage(offer, {
    name: player.name, level, positions: (positions.length ? positions : planProfile(plan?.profile_json).positions).map(positionName),
    lastWindow: lastWindow(plan && { package: plan.package, windows: plan.windows, window1: plan.window1, window2Months: plan.window2_months, preferredWindow: plan.preferred_window }, utcDay((deps.now ?? Date.now)())),
  });
}

/** What the admin's card shows: what is set, and the player's stage ("Follow the stage" depends on it). */
export type AdminNextWindow = NextWindowSettings & { stage: number };
export async function adminNextWindow(database: D1Database, accountId: string): Promise<AdminNextWindow> {
  const { settings, stage } = await readRow(database, accountId);
  return { ...settings, stage };
}
