import { REWARD_MINOR, creditExpiry, paidMoment, referralStanding, rewardKind } from "@/lib/referral-rewards";
import type { Payee, ReferralFacts, ReferralStanding, RewardFact, RewardKind, SettlementFact } from "@/lib/referral-rewards";
import { isOneWindow } from "@/lib/membership";
import { dueOf, hasSecondPayment, instalmentCovered, judgedMinor, scheduleOf } from "./payment-flow";
import type { PlanRow } from "./payment-flow";
import { referralOfSubmission, referrerAt, statusReturnedTo } from "./referrals";

/**
 * Issue #796 (epic #787): the referral rewards of one referrer, from D1. `referral_rewards` holds one row per friend, written the first time the friend's plan is found paid in full;
 * the periods, the bonus, the expiry and the totals are worked out (`referralStanding`). Writing converges: the row is made from stored facts only (the payments, the referrer's
 * status history), so it is the same whether a payment writes it at once, a later read does, or both do. Nothing here pays, invoices or refunds.
 * `payment-flow.ts` imports this module, so import only leaf modules here: one that leads to `videos.ts` or `cv.ts` changes the load order and breaks their SQL constants. The card's read is in `referral-progress.ts`.
 */

type PaidPlan = Pick<PlanRow, "submission_id" | "status" | "package" | "payment_option" | "bt_price_minor" | "standard_price_minor" | "saving_minor" | "split_first_minor" | "split_second_minor" | "paid_in_full_card" | "paid_in_full_at"
  | "next_seq" | "next_due_minor" | "next_due_allowance_minor" | "schedule_json" | "fx_rates_json" | "fx_currency" | "fx_rate"> & { funds_received_at: string | null; upgraded_on: string | null; upgraded_at: string | null };
type Part = { submission_id: string; seq: number; amount_minor: number | null; currency: string | null; received_minor: number | null; received_on: string | null; recorded_at: string; rejected_at: null };
/** The last time an instalment that was not exactly paid was accepted: within the tolerance (`fx_variance`, with that tolerance), or by the funds approver (`payment_overridden`). */
type Accepted = { submission_id: string; kind: "fx_variance" | "payment_overridden"; seq: number; tolerance: number | null; at: string };
type Friend = { submissionId: string; paidAt: string | null; oneWindow: boolean; upgradedAt: string | null };

/**
 * When a plan was paid in full, or null while it is not: Funds received, every instalment has a recorded part of its own that is not voided, and the last one is covered (`instalmentCovered`: a
 * short one only when it was accepted; an earlier one closes only when it is covered or accepted). A plan paid at once, by transfer or by card, has one instalment (`hasSecondPayment`). Money in
 * another currency that waits for its EUR amount is not counted yet. The fully paid stamp is not read, because voiding the last payment never clears it.
 * The day is the first moment at which the parts, in the order the money arrived, cover every instalment, so a small extra transfer after it moves nothing. When that needed the funds
 * approver, it is not before the approval.
 */
function paidInFullAt(plan: PaidPlan, parts: readonly Part[], accepted: readonly Accepted[], waitingSeqs: readonly (number | null)[]): string | null {
  if (plan.status !== "funds_received" || !plan.funds_received_at) return null;
  const last = hasSecondPayment(plan) ? plan.next_seq ?? 2 : 1, lastDue = last > 1 ? plan.next_due_minor ?? plan.split_second_minor! : dueOf(plan, 1);
  if (Array.from({ length: last }, (_, index) => index + 1).some(seq => !parts.some(part => part.seq === seq))) return null;
  // Funds received closed the wait of the first payment.
  if (last > 1 && (last < (scheduleOf(plan)?.length ?? 2) || waitingSeqs.some(seq => (seq ?? 1) > 1) || !instalmentCovered(parts, last, plan, lastDue, plan.next_due_allowance_minor ?? 0))) return null;
  const event = (kind: Accepted["kind"], seq: number) => accepted.find(row => row.kind === kind && row.seq === seq);
  const instalments = Array.from({ length: last }, (_, index) => {
    const seq = index + 1, enough = (seq === last ? lastDue : dueOf(plan, seq)) - (event("fx_variance", seq)?.tolerance ?? 0);
    // One that was accepted below that is covered by all the money it has.
    return { seq, enough, needed: Math.min(enough, judgedMinor(parts, seq, plan)), approvedAt: event("payment_overridden", seq)?.at };
  });
  const arrived = parts.map(part => ({ ...part, at: paidMoment(part.recorded_at, part.received_on) })).sort((a, b) => a.at.localeCompare(b.at));
  const count = 1 + arrived.findIndex((_, index) => instalments.every(({ seq, needed }) => judgedMinor(arrived.slice(0, index + 1), seq, plan) >= needed)), counted = arrived.slice(0, count);
  const approvals = instalments.flatMap(({ seq, enough, approvedAt }) => (approvedAt && judgedMinor(counted, seq, plan) < enough ? [paidMoment(approvedAt, null)] : []));
  return [counted.at(-1)!.at, ...approvals].sort().at(-1)!;
}

/** The plans that can belong to a friend of this referrer: by email or contact, as `referralOfSubmission` looks, and those that already have a reward. `account`: a numbered bind. */
const FRIENDS_PLANS = (account: string) => {
  const applied = (column: string) => `(SELECT ${column} FROM referral_applications WHERE referrer_account_id = ${account} AND rejected_reason IS NULL)`;
  return `(s.id IN (SELECT submission_id FROM referral_rewards WHERE referrer_account_id = ${account})
    OR lower(trim(s.player_email)) IN ${applied("email")} OR s.ghl_contact_id IN ${applied("ghl_contact_id")} OR p.lead_contact_id IN ${applied("ghl_contact_id")})`;
};

/** The plans past Funds received that `where` finds (`?1` is `bind`), each with the day it was paid in full. */
async function readPlans(database: D1Database, where: string, bind: string): Promise<Map<string, Friend>> {
  const { results: plans } = await database.prepare(`SELECT s.id AS submission_id, s.status, p.package, p.payment_option, p.bt_price_minor, p.standard_price_minor, p.saving_minor, p.split_first_minor, p.split_second_minor, p.paid_in_full_card,
      p.paid_in_full_at, p.next_seq, p.next_due_minor, p.next_due_allowance_minor, p.schedule_json, p.fx_rates_json, p.fx_currency, p.fx_rate, p.funds_received_at, u.paid_on AS upgraded_on, u.recorded_at AS upgraded_at
    FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id LEFT JOIN membership_upgrade_payments u ON u.submission_id = s.id AND u.undone_at IS NULL
    WHERE s.flow_version = 2 AND s.status = 'funds_received' AND ${where}`).bind(bind).all<PaidPlan>();
  if (!plans.length) return new Map();
  const ids = JSON.stringify(plans.map(plan => plan.submission_id)), of = (sql: string) => database.prepare(sql).bind(ids);
  const [parts, accepted, waiting] = await database.batch([
    of("SELECT submission_id, seq, amount_minor, currency, received_minor, received_on, recorded_at, rejected_at FROM plan_payments WHERE submission_id IN (SELECT value FROM json_each(?)) AND rejected_at IS NULL AND recorded_at IS NOT NULL"),
    of(`SELECT submission_id, kind, json_extract(detail_json, '$.seq') AS seq, json_extract(detail_json, '$.toleranceMinor') AS tolerance, max(at) AS at FROM plan_events
      WHERE submission_id IN (SELECT value FROM json_each(?)) AND kind IN ('fx_variance', 'payment_overridden') AND json_valid(detail_json) GROUP BY submission_id, kind, json_extract(detail_json, '$.seq')`),
    of("SELECT submission_id, seq FROM payment_tasks WHERE submission_id IN (SELECT value FROM json_each(?)) AND kind = 'convert' AND deposit_id IS NULL AND status = 'open'"),
  ]) as [D1Result<Part>, D1Result<Accepted>, D1Result<{ submission_id: string; seq: number | null }>];
  return new Map(plans.map(plan => {
    const id = plan.submission_id, mine = (row: { submission_id: string }) => row.submission_id === id;
    return [id, { submissionId: id, oneWindow: isOneWindow(plan.package), upgradedAt: plan.upgraded_at && paidMoment(plan.upgraded_at, plan.upgraded_on),
      paidAt: paidInFullAt(plan, parts.results.filter(mine), accepted.results.filter(mine), waiting.results.filter(mine).map(row => row.seq)) }];
  }));
}
/** Whether this one plan is paid in full now, by the same rule as a reward. */
export const planPaidInFull = async (database: D1Database, submissionId: string) => !!(await readPlans(database, "s.id = ?1", submissionId)).get(submissionId)?.paidAt;

type RewardRow = { application_id: string; applied_at: string; submission_id: string | null; paid_at: string; amount_minor: number; kind: RewardKind; payee: Payee; email_matched: number; confirmed_at: string | null; removed_at: string | null; settled: number };
/** The referrer's attributed applications, each with its reward when it has one. */
const rowsStatement = (database: D1Database, accountId: string) => database.prepare(`SELECT r.id AS application_id, r.applied_at, w.submission_id, w.paid_at, w.amount_minor, w.kind, w.payee, w.email_matched, w.confirmed_at, w.removed_at,
    EXISTS (SELECT 1 FROM referral_settlements t WHERE t.application_id = r.id AND t.part <> 'bonus' AND t.undone_at IS NULL) AS settled
  FROM referral_applications r LEFT JOIN referral_rewards w ON w.application_id = r.id WHERE r.referrer_account_id = ? AND r.rejected_reason IS NULL ORDER BY r.applied_at, r.id`).bind(accountId);
const isFirm = (row: RewardRow) => row.email_matched === 1 || !!row.confirmed_at;
const NOT_SETTLED = "removed_at IS NULL AND NOT EXISTS (SELECT 1 FROM referral_settlements t WHERE t.application_id = referral_rewards.application_id AND t.part <> 'bonus' AND t.undone_at IS NULL)";

/** The day that counts: never before the application. */
const fromApplication = (paidAt: string, appliedAt: string) => (paidAt < appliedAt ? appliedAt : paidAt);
/** Writes what the payments say now. Answers whether it wrote anything. */
async function writeRewards(database: D1Database, accountId: string, rows: readonly RewardRow[], plans: ReadonlyMap<string, Friend>, now: string): Promise<boolean> {
  let wrote = false;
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
    const paidAt = fromApplication(best.paidAt, row.applied_at);
    if (best === current && row.paid_at === paidAt) {
      const status = row.kind === "held" ? await statusReturnedTo(database, accountId, row.paid_at) : null;
      if (!status) continue;
      await database.prepare(`UPDATE referral_rewards SET kind = ? WHERE application_id = ? AND kind = 'held' AND paid_at = ?`).bind(rewardKind(status), row.application_id, paidAt).run();
      wrote = true;
      continue;
    }
    const referrer = await referrerAt(database, accountId, paidAt), kind = rewardKind(referrer.status ?? null);
    const returned = kind === "held" ? await statusReturnedTo(database, accountId, paidAt) : null;
    await database.prepare(`INSERT INTO referral_rewards(application_id, submission_id, referrer_account_id, paid_at, amount_minor, kind, payee, email_matched, created_at)
        SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9 WHERE NOT EXISTS (SELECT 1 FROM referral_rewards o WHERE o.submission_id = ?2 AND o.application_id <> ?1)
      ON CONFLICT(application_id) DO UPDATE SET submission_id = excluded.submission_id, paid_at = excluded.paid_at, amount_minor = excluded.amount_minor, kind = excluded.kind, payee = excluded.payee,
        email_matched = excluded.email_matched, confirmed_at = iif(submission_id = excluded.submission_id, confirmed_at, NULL), confirmed_by = iif(submission_id = excluded.submission_id, confirmed_by, NULL) WHERE ${NOT_SETTLED}`)
      .bind(row.application_id, best.submissionId, accountId, paidAt, best.oneWindow ? REWARD_MINOR.one_window : REWARD_MINOR.two_window, returned ? rewardKind(returned) : kind, referrer.adult ? "player" : "parent", best.matched ? 1 : 0, now).run();
    wrote = true;
  }
  return wrote;
}

/**
 * `version`: changes with every settlement, confirmation and removal of this referrer, and with everything that can make a friend's plan paid in full or not: a payment recorded, voided or given its
 * EUR amount, an instalment accepted or moved on, Funds received, a paid upgrade. It covers the same plans as the facts (`FRIENDS_PLANS`), also those with no reward yet. So an admin's write is refused
 * when anything it was worked out from changed after it was read. `account`: a numbered bind. The plans are looked for only when somebody applied through the referrer's link.
 */
export type StoredStanding = ReferralStanding & { version: string; /** What it was worked out from, for the server only: it names applications. */ facts: ReferralFacts };
export const VERSION_SQL = (account: string) => `(SELECT (SELECT count(*) || ':' || count(undone_at) FROM referral_settlements WHERE referrer_account_id = ${account})
  || '/' || (SELECT count(*) || ':' || count(confirmed_at) || ':' || count(removed_at) FROM referral_rewards WHERE referrer_account_id = ${account})
  || '/' || CASE WHEN EXISTS (SELECT 1 FROM referral_applications WHERE referrer_account_id = ${account}) THEN (SELECT json_group_array(state) FROM (
    SELECT json_array(s.id, s.status, p.next_seq, p.next_due_minor, p.next_due_allowance_minor,
      (SELECT json_array(count(*), count(recorded_at), count(rejected_at), sum(amount_minor)) FROM plan_payments WHERE submission_id = s.id),
      (SELECT count(*) FROM payment_tasks WHERE submission_id = s.id AND kind = 'convert' AND status = 'open'),
      (SELECT id FROM membership_upgrade_payments WHERE submission_id = s.id AND undone_at IS NULL)) AS state
    FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id WHERE s.flow_version = 2 AND ${FRIENDS_PLANS(account)} ORDER BY s.id)) ELSE '' END)`;

/** The version comes first and the payments after it, so a change in between makes the version old and never the facts. */
async function readFacts(database: D1Database, accountId: string) {
  const [{ results: [{ version }] }, { results: rows }, { results: settlements }] = await database.batch([
    database.prepare(`SELECT ${VERSION_SQL("?1")} AS version`).bind(accountId), rowsStatement(database, accountId),
    database.prepare("SELECT application_id AS applicationId, part, kind, amount_minor AS amountMinor, payee FROM referral_settlements WHERE referrer_account_id = ? AND undone_at IS NULL").bind(accountId),
  ]) as [D1Result<{ version: string }>, D1Result<RewardRow>, D1Result<SettlementFact>];
  return { version, rows, settlements, plans: rows.length ? await readPlans(database, FRIENDS_PLANS("?1"), accountId) : new Map<string, Friend>() };
}

/** THE standing of a referrer at `now`, for the card and the admin page (#797). Null when nobody applied through their link. It first writes the rewards that the payments show. */
export async function readReferralStanding(database: D1Database, accountId: string, now: number): Promise<StoredStanding | null> {
  let facts = await readFacts(database, accountId);
  if (!facts.rows.length) return null;
  if (await writeRewards(database, accountId, facts.rows, facts.plans, new Date(now).toISOString())) facts = await readFacts(database, accountId);
  const { version, rows, settlements, plans } = facts;
  const rewards = rows.flatMap((row): RewardFact[] => {
    if (!row.submission_id) return [];
    const plan = plans.get(row.submission_id);
    return [{ applicationId: row.application_id, paidAt: row.paid_at, amountMinor: row.amount_minor, upgradedAt: plan?.upgradedAt ?? null, kind: row.kind, payee: row.payee, confirmed: isFirm(row),
      fullSince: plan?.paidAt && !row.removed_at ? fromApplication(plan.paidAt, row.applied_at) : null }];
  });
  const known: ReferralFacts = { applications: rows.map(row => ({ id: row.application_id, appliedAt: row.applied_at })), rewards, settlements };
  return { ...referralStanding(known, now), version, facts: known };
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

/** In the export of a player who is not proven to be 18, whether or not there are any. */
const GUARDIAN_RECORDS = "Some records are shown to your parent or guardian. Ask the team for them.";
/**
 * The privacy export: the player's rewards as a referrer, with no friend and no application in it, and the upgrades they paid themselves. Under 18 (`referrerAt`, the check of the card) only the
 * upgrades: the rewards are for the guardian. A reward that waits for an admin is left out, because it can be about another person's payment.
 */
export async function exportReferralRewards(database: D1Database, accountId: string, now: number) {
  const { results: upgradePayments } = await database.prepare(`SELECT u.amount_minor AS amountMinor, u.paid_on AS paidOn, u.undone_at AS undoneAt FROM membership_upgrade_payments u JOIN onboarding_submissions s ON s.id = u.submission_id
    WHERE s.player_account_id = ? ORDER BY u.paid_on`).bind(accountId).all<{ amountMinor: number; paidOn: string; undoneAt: string | null }>();
  if (!(await referrerAt(database, accountId, new Date(now).toISOString())).adult) return { note: GUARDIAN_RECORDS, upgradePayments };
  const rewards = await database.prepare(`SELECT paid_at AS earnedAt, amount_minor AS amountMinor, kind, payee, removed_at AS removedAt FROM referral_rewards
    WHERE referrer_account_id = ? AND (email_matched = 1 OR confirmed_at IS NOT NULL) ORDER BY paid_at`).bind(accountId).all<{ earnedAt: string; amountMinor: number; kind: RewardKind; payee: Payee; removedAt: string | null }>();
  const settlements = await database.prepare("SELECT part, kind, amount_minor AS amountMinor, payee, settled_at AS settledAt, undone_at AS undoneAt FROM referral_settlements WHERE referrer_account_id = ? ORDER BY settled_at, id").bind(accountId).all<Record<string, unknown>>();
  return { rewards: rewards.results.map(row => ({ ...row, expiresAt: row.kind === "credit" ? creditExpiry(row.earnedAt) : null })), settlements: settlements.results, upgradePayments };
}
/** "Anonymise player": the admin's own words about a removed reward go, on the player's rewards and on the reward for the player. The amounts and dates stay, as the payment ledger does. */
export const anonymiseReferralRewards = (database: D1Database, accountId: string) =>
  database.prepare(`UPDATE referral_rewards SET removed_reason = '(removed)' WHERE removed_reason IS NOT NULL AND (referrer_account_id = ?1 OR submission_id IN (SELECT id FROM onboarding_submissions WHERE player_account_id = ?1))`).bind(accountId);
