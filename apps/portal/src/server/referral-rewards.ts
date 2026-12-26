import { REWARD_MINOR, creditExpiry, paidMoment, referralProgress, referralStanding, rewardKind } from "@/lib/referral-rewards";
import type { Payee, ReferralProgress, ReferralStanding, RewardFact, RewardKind, SettlementFact } from "@/lib/referral-rewards";
import { isOneWindow } from "@/lib/membership";
import { ownNextWindow } from "./next-window";
import { hasSecondPayment, instalmentCovered, scheduleOf } from "./payment-flow";
import type { PlanRow } from "./payment-flow";
import { referralOfSubmission, referrerAt, statusReturnedTo } from "./referrals";

/**
 * Issue #796 (epic #787): the referral rewards of one referrer, from D1. `referral_rewards` holds one row per friend, written the first time the friend's plan is found paid in full;
 * the periods, the bonus, the expiry and the totals are worked out (`referralStanding`). Writing converges: the row is made from stored facts only (the payments, the referrer's
 * status history), so it is the same whether a payment writes it at once, a later read does, or both do. Nothing here pays, invoices or refunds.
 */

type PaidPlan = Pick<PlanRow, "submission_id" | "status" | "package" | "payment_option" | "paid_in_full_card" | "paid_in_full_at" | "split_second_minor" | "next_seq" | "next_due_minor" | "next_due_allowance_minor" | "schedule_json"
  | "fx_rates_json" | "fx_currency" | "fx_rate"> & { funds_received_at: string | null; upgraded_on: string | null; upgraded_at: string | null };
type Part = { submission_id: string; seq: number; amount_minor: number | null; currency: string | null; received_minor: number | null; received_on: string | null; recorded_at: string; rejected_at: null };
type Friend = { submissionId: string; paidAt: string | null; oneWindow: boolean; upgradedAt: string | null };

/**
 * When a plan was paid in full, or null while it is not: Funds received, and the last instalment covered by recorded parts that are not voided (`instalmentCovered`: a short one only when it
 * was accepted). Money in another currency that waits for its EUR amount is not counted yet. The fully paid stamp is not read, because voiding the last payment never clears it.
 */
function paidInFullAt(plan: PaidPlan, parts: readonly Part[], acceptedAt: string | null, waitingSeqs: readonly (number | null)[]): string | null {
  if (plan.status !== "funds_received" || !plan.funds_received_at || !parts.length) return null;
  if (hasSecondPayment(plan)) {
    const seq = plan.next_seq ?? 2;
    if (seq < (scheduleOf(plan)?.length ?? 2) || waitingSeqs.includes(seq) || !instalmentCovered(parts, seq, plan, plan.next_due_minor ?? plan.split_second_minor!, plan.next_due_allowance_minor ?? 0)) return null;
  }
  return [...parts.map(part => paidMoment(part.recorded_at, part.received_on)), ...(acceptedAt ? [paidMoment(acceptedAt, null)] : [])].sort().at(-1)!;
}

/** The plans that can belong to a friend of this referrer: by email or contact, as `referralOfSubmission` looks, and those that already have a reward. */
const FRIENDS_PLANS = `SELECT s.id AS submission_id, s.status, p.package, p.payment_option, p.paid_in_full_card, p.paid_in_full_at, p.split_second_minor, p.next_seq, p.next_due_minor, p.next_due_allowance_minor, p.schedule_json,
    p.fx_rates_json, p.fx_currency, p.fx_rate, p.funds_received_at, u.paid_on AS upgraded_on, u.recorded_at AS upgraded_at
  FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id LEFT JOIN membership_upgrade_payments u ON u.submission_id = s.id
  WHERE s.flow_version = 2 AND s.status = 'funds_received' AND (s.id IN (SELECT submission_id FROM referral_rewards WHERE referrer_account_id = ?1)
    OR EXISTS (SELECT 1 FROM referral_applications r WHERE r.referrer_account_id = ?1 AND r.rejected_reason IS NULL AND (r.email = lower(trim(s.player_email)) OR r.ghl_contact_id IN (s.ghl_contact_id, p.lead_contact_id))))`;

async function friendsPlans(database: D1Database, accountId: string): Promise<Map<string, Friend>> {
  const { results: plans } = await database.prepare(FRIENDS_PLANS).bind(accountId).all<PaidPlan>();
  if (!plans.length) return new Map();
  const ids = JSON.stringify(plans.map(plan => plan.submission_id)), of = (sql: string) => database.prepare(sql).bind(ids);
  const [parts, accepted, waiting] = await database.batch([
    of("SELECT submission_id, seq, amount_minor, currency, received_minor, received_on, recorded_at, rejected_at FROM plan_payments WHERE submission_id IN (SELECT value FROM json_each(?)) AND rejected_at IS NULL AND recorded_at IS NOT NULL"),
    of("SELECT submission_id, max(at) AS at FROM plan_events WHERE submission_id IN (SELECT value FROM json_each(?)) AND kind = 'payment_overridden' GROUP BY submission_id"),
    of("SELECT submission_id, seq FROM payment_tasks WHERE submission_id IN (SELECT value FROM json_each(?)) AND kind = 'convert' AND deposit_id IS NULL AND status = 'open'"),
  ]) as [D1Result<Part>, D1Result<{ submission_id: string; at: string }>, D1Result<{ submission_id: string; seq: number | null }>];
  return new Map(plans.map(plan => {
    const id = plan.submission_id, mine = (row: { submission_id: string }) => row.submission_id === id;
    return [id, { submissionId: id, oneWindow: isOneWindow(plan.package), upgradedAt: plan.upgraded_at && paidMoment(plan.upgraded_at, plan.upgraded_on),
      paidAt: paidInFullAt(plan, parts.results.filter(mine), accepted.results.find(mine)?.at ?? null, waiting.results.filter(mine).map(row => row.seq)) }];
  }));
}

type RewardRow = { application_id: string; applied_at: string; submission_id: string | null; paid_at: string; amount_minor: number; kind: RewardKind; payee: Payee; email_matched: number; confirmed_at: string | null; removed_at: string | null; settled: number };
/** The referrer's attributed applications, each with its reward when it has one. */
const rowsStatement = (database: D1Database, accountId: string) => database.prepare(`SELECT r.id AS application_id, r.applied_at, w.submission_id, w.paid_at, w.amount_minor, w.kind, w.payee, w.email_matched, w.confirmed_at, w.removed_at,
    EXISTS (SELECT 1 FROM referral_settlements t WHERE t.application_id = r.id AND t.part <> 'bonus' AND t.undone_at IS NULL) AS settled
  FROM referral_applications r LEFT JOIN referral_rewards w ON w.application_id = r.id WHERE r.referrer_account_id = ? AND r.rejected_reason IS NULL ORDER BY r.applied_at, r.id`).bind(accountId);
const isFirm = (row: RewardRow) => row.email_matched === 1 || !!row.confirmed_at;
const NOT_SETTLED = "removed_at IS NULL AND NOT EXISTS (SELECT 1 FROM referral_settlements t WHERE t.application_id = referral_rewards.application_id AND t.part <> 'bonus' AND t.undone_at IS NULL)";

/** Writes what the payments say now. */
async function writeRewards(database: D1Database, accountId: string, rows: readonly RewardRow[], plans: ReadonlyMap<string, Friend>, now: string): Promise<void> {
  const taken = new Set(rows.map(row => row.submission_id)), byApplication = new Map<string, (Friend & { paidAt: string; matched: boolean })[]>();
  for (const plan of plans.values()) {
    if (!plan.paidAt || taken.has(plan.submissionId)) continue;
    const referral = await referralOfSubmission(database, plan.submissionId);
    if (referral?.referrerAccountId === accountId) byApplication.set(referral.id, [...(byApplication.get(referral.id) ?? []), { ...plan, paidAt: plan.paidAt, matched: referral.emailMatches }]);
  }
  for (const row of rows) {
    // What was paid out, used or removed is final: a void and a new payment never make a second reward.
    if (row.settled || row.removed_at) continue;
    const own = row.submission_id ? plans.get(row.submission_id) : undefined, current = own?.paidAt ? { ...own, paidAt: own.paidAt, matched: row.email_matched === 1 } : null;
    const others = (byApplication.get(row.application_id) ?? []).sort((a, b) => Number(b.matched) - Number(a.matched) || a.paidAt.localeCompare(b.paidAt));
    // The friend's own plan comes before one that only shares a contact, such as a brother's.
    const best = current && (isFirm(row) || !others[0]?.matched) ? current : others[0] ?? current;
    if (!best) continue;
    const paidAt = best.paidAt < row.applied_at ? row.applied_at : best.paidAt;
    if (best === current && row.paid_at === paidAt) {
      const status = row.kind === "held" ? await statusReturnedTo(database, accountId, row.paid_at) : null;
      if (status) await database.prepare(`UPDATE referral_rewards SET kind = ? WHERE application_id = ? AND kind = 'held' AND paid_at = ?`).bind(rewardKind(status), row.application_id, paidAt).run();
      continue;
    }
    const referrer = await referrerAt(database, accountId, paidAt), kind = rewardKind(referrer.status ?? null);
    const returned = kind === "held" ? await statusReturnedTo(database, accountId, paidAt) : null;
    await database.prepare(`INSERT INTO referral_rewards(application_id, submission_id, referrer_account_id, paid_at, amount_minor, kind, payee, email_matched, created_at)
        SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9 WHERE NOT EXISTS (SELECT 1 FROM referral_rewards o WHERE o.submission_id = ?2 AND o.application_id <> ?1)
      ON CONFLICT(application_id) DO UPDATE SET submission_id = excluded.submission_id, paid_at = excluded.paid_at, amount_minor = excluded.amount_minor, kind = excluded.kind, payee = excluded.payee,
        email_matched = excluded.email_matched, confirmed_at = iif(submission_id = excluded.submission_id, confirmed_at, NULL), confirmed_by = iif(submission_id = excluded.submission_id, confirmed_by, NULL) WHERE ${NOT_SETTLED}`)
      .bind(row.application_id, best.submissionId, accountId, paidAt, best.oneWindow ? REWARD_MINOR.one_window : REWARD_MINOR.two_window, returned ? rewardKind(returned) : kind, referrer.adult ? "player" : "parent", best.matched ? 1 : 0, now).run();
  }
}

/** `version`: changes with every settlement, confirmation and removal of this referrer, so an admin's write can refuse when somebody else was first. */
export type StoredStanding = ReferralStanding & { version: string };
export const VERSION_SQL = (account: string) => `(SELECT (SELECT count(*) || ':' || count(undone_at) FROM referral_settlements WHERE referrer_account_id = ${account})
  || '/' || (SELECT count(*) || ':' || count(confirmed_at) || ':' || count(removed_at) FROM referral_rewards WHERE referrer_account_id = ${account}))`;

/** THE standing of a referrer at `now`, for the card and the admin page (#797). Null when nobody applied through their link. It first writes the rewards that the payments show. */
export async function readReferralStanding(database: D1Database, accountId: string, now: number): Promise<StoredStanding | null> {
  const { results: before } = await rowsStatement(database, accountId).all<RewardRow>();
  if (!before.length) return null;
  const plans = await friendsPlans(database, accountId);
  await writeRewards(database, accountId, before, plans, new Date(now).toISOString());
  // One batch, so the version is the one of these rows.
  const [{ results: [{ version }] }, { results: rows }, { results: settlements }] = await database.batch([
    database.prepare(`SELECT ${VERSION_SQL("?1")} AS version`).bind(accountId), rowsStatement(database, accountId),
    database.prepare("SELECT application_id AS applicationId, part, kind, amount_minor AS amountMinor FROM referral_settlements WHERE referrer_account_id = ? AND undone_at IS NULL").bind(accountId),
  ]) as [D1Result<{ version: string }>, D1Result<RewardRow>, D1Result<SettlementFact>];
  const rewards = rows.flatMap((row): RewardFact[] => {
    if (!row.submission_id) return [];
    const plan = plans.get(row.submission_id);
    return [{ applicationId: row.application_id, paidAt: row.paid_at, amountMinor: row.amount_minor, upgradedAt: plan?.upgradedAt ?? null, kind: row.kind, payee: row.payee, confirmed: isFirm(row), stands: !!plan?.paidAt && !row.removed_at }];
  });
  return { ...referralStanding({ applications: rows.map(row => ({ id: row.application_id, appliedAt: row.applied_at })), rewards, settlements }, now), version };
}

/**
 * Called after a payment is recorded or accepted: when it belongs to a referred friend whose plan is now paid in full, the reward is written with the referrer's status of that moment.
 * It never throws and never changes the payment; a write that failed is made up for at the next read.
 */
export async function recordReferralReward(database: D1Database, submissionId: string, now = Date.now()): Promise<void> {
  try {
    const referral = await referralOfSubmission(database, submissionId);
    if (referral) await readReferralStanding(database, referral.referrerAccountId, now);
  } catch { console.error(JSON.stringify({ event: "referral_reward_failed" })); }
}

/** What the referral card shows for this player. The price is only their own (`ownNextWindow`): a completed player on a contact that may be a sibling's gets none. */
export async function ownReferralProgress(database: D1Database, accountId: string, now: number, zone?: string): Promise<ReferralProgress> {
  const [standing, offer] = await Promise.all([readReferralStanding(database, accountId, now), ownNextWindow(database, accountId)]);
  return referralProgress(standing ?? referralStanding({ applications: [], rewards: [], settlements: [] }, now), offer?.priceMinor ?? null, now, zone);
}

/** The privacy export: the player's rewards as a referrer, with no friend and no application in it, and the upgrades they paid themselves. */
export async function exportReferralRewards(database: D1Database, accountId: string) {
  const rewards = await database.prepare(`SELECT w.paid_at AS earnedAt, w.amount_minor AS amountMinor, w.kind, w.payee, w.email_matched = 0 AND w.confirmed_at IS NULL AS toConfirm, w.removed_at AS removedAt
    FROM referral_rewards w WHERE w.referrer_account_id = ? ORDER BY w.paid_at`).bind(accountId).all<{ earnedAt: string; amountMinor: number; kind: RewardKind; payee: Payee; toConfirm: number; removedAt: string | null }>();
  const settlements = await database.prepare("SELECT part, kind, amount_minor AS amountMinor, settled_at AS settledAt, undone_at AS undoneAt FROM referral_settlements WHERE referrer_account_id = ? ORDER BY settled_at, id").bind(accountId).all<Record<string, unknown>>();
  const upgrades = await database.prepare(`SELECT u.amount_minor AS amountMinor, u.paid_on AS paidOn FROM membership_upgrade_payments u JOIN onboarding_submissions s ON s.id = u.submission_id WHERE s.player_account_id = ? ORDER BY u.paid_on`)
    .bind(accountId).all<{ amountMinor: number; paidOn: string }>();
  return { rewards: rewards.results.map(row => ({ ...row, toConfirm: row.toConfirm === 1, expiresAt: row.kind === "credit" ? creditExpiry(row.earnedAt) : null })), settlements: settlements.results, upgradePayments: upgrades.results };
}
/** "Anonymise player": the admin's own words about a removed reward go, on the player's rewards and on the reward for the player. The amounts and dates stay, as the payment ledger does. */
export const anonymiseReferralRewards = (database: D1Database, accountId: string) =>
  database.prepare(`UPDATE referral_rewards SET removed_reason = '(removed)' WHERE removed_reason IS NOT NULL AND (referrer_account_id = ?1 OR submission_id IN (SELECT id FROM onboarding_submissions WHERE player_account_id = ?1))`).bind(accountId);
