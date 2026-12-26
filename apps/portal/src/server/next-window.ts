import { NEXT_WINDOW_DRAFT_FAILED, nextWindowMessage, nextWindowOffer } from "@/lib/next-window";
import type { CreditPrice, NextWindowOffer, NextWindowSettings, PlacedSetting, PlanWindows } from "@/lib/next-window";
import { playerTier } from "@/lib/levels";
import { positionName } from "@/lib/player-detail";
import { accountContactSql } from "./migrated-access";
import { ownContactIds } from "./contact-ownership";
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

/**
 * The offer the player may see, or null: only a completed player, and only when the contact that says Completed is provably theirs (`ownContactIds`), so a sibling registered on the
 * same family contact gets nothing from it. Home's button and the message both read it.
 */
export async function ownNextWindow(database: D1Database, accountId: string): Promise<NextWindowOffer | null> {
  const contactId = await database.prepare(`SELECT contact_id FROM player_contacts WHERE contact_id = ${accountContactSql("?1")} AND status = 'completed'`).bind(accountId).first<string>("contact_id");
  if (!contactId || !(await ownContactIds(database, accountId, [contactId])).has(contactId)) return null;
  return playerNextWindow(database, accountId);
}

type PlanRow = PlanWindows & { playing_level: string | null; profile_json: string | null };
const PAID_PLAN_SQL = `SELECT p.playing_level, p.profile_json, p.package, p.windows, pp.window1
  FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id LEFT JOIN plan_pathway pp ON pp.submission_id = s.id
  WHERE s.player_account_id = ? AND s.purged_at IS NULL AND p.funds_received_at IS NOT NULL ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1`;

/** The message the player's button starts, or null when they have no button (`ownNextWindow`). `positions` are the player record's; without any, the plan's. The level is the plan's, never the one an admin set for matching. `credit`: the price with their referral credit (`ownReferralPrice`). */
export async function nextWindowDraft(database: D1Database, player: { id: string; name: string }, positions: readonly string[], credit?: CreditPrice): Promise<string | null> {
  const offer = await ownNextWindow(database, player.id);
  if (!offer) return null;
  const plan = await database.prepare(PAID_PLAN_SQL).bind(player.id).first<PlanRow>();
  return nextWindowMessage(offer, {
    name: player.name, level: playerTier(null, plan?.playing_level) ?? (plan?.playing_level?.trim() || null),
    positions: (positions.length ? positions : planProfile(plan?.profile_json).positions).map(positionName), windows: plan,
  }, credit);
}

/** How a messages page's composer starts from the button: the message, or empty with a line that says so when it could not be read. */
export async function nextWindowStart(database: D1Database, player: { id: string; name: string }, positions: readonly string[], credit?: CreditPrice): Promise<{ prefill: string; note: string }> {
  try { return { prefill: await nextWindowDraft(database, player, positions, credit) ?? "", note: "" }; }
  catch { console.error(JSON.stringify({ event: "next_window_draft_failed" })); return { prefill: "", note: NEXT_WINDOW_DRAFT_FAILED }; }
}

/** What the admin's card shows: what is set, and the player's stage ("Follow the stage" depends on it). */
export type AdminNextWindow = NextWindowSettings & { stage: number };
/** Null when the page's contact is not provably this account's: it may be a family member's, so nothing is shown or saved there. */
export async function adminNextWindow(database: D1Database, accountId: string, contactId: string): Promise<AdminNextWindow | null> {
  if (!(await ownContactIds(database, accountId, [contactId])).has(contactId)) return null;
  const { settings, stage } = await readRow(database, accountId);
  return { ...settings, stage };
}
