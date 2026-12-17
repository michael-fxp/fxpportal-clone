import { euro, packageLabel, todayIn } from "@/lib/payment-plan";
import { playerDate } from "@/lib/dates";
import { deadlineText, timedDeadlineDate, zoneCity } from "@/lib/letter-fields";
import { countryZone } from "@/lib/registration";
import { fullyPaidMail, offerEndedMail, offerReopenedMail, payerReminderMail, smallBalanceMail } from "@/lib/payment-flow-mail";
import { raiseAdminFlag } from "./admin-flags";
import { normalAddress, recipients, sendOnce } from "./mail-once";
import type { MailGuard, MailTarget } from "./mail-once";
import { dueOf, judgedOf, nameOf, nextDueSql, payerIsSeparate, readTolerance, reopenState, scheduleOf, sendLogged, toleranceAccepts } from "./payment-flow";
import type { FlowDeps, PlanRow } from "./payment-flow";

/**
 * Issue #337, PR B (PRD "Email redesign (Black Card)", section 8): who gets the offer and payment event emails, and their once-per-event sends (server/mail-once.ts).
 *
 * - 24, offer ends soon: the payer reminder keeps its own key and WhatsApp copy (payment-flow-jobs.ts); the player and the linked parent get their own copy here, deduped against
 *   the payer and each other.
 * - 25, offer ended; 26, offer reopened: the player, plus the payer and the linked parent, deduped.
 * - 28, small balance (issue #594: at once when a bank transfer is short by more than the tolerance, to the player and the payer); 30, fully paid: the player, or the payer when someone else pays (PRD section 2: "Player, or payer").
 *
 * Every send goes through `sendLogged`, so the recipient guard outside production and the evidence log apply; the mailer adds the `[staging]` or `[local]` subject prefix.
 */

/** The linked parent's login address (as "You're in" reads it), or null. */
async function parentAddress(database: D1Database, plan: Pick<PlanRow, "parent_account_id">): Promise<string | null> {
  if (!plan.parent_account_id) return null;
  return (await database.prepare("SELECT email FROM account WHERE id = ? AND role = 'parent' AND status <> 'disabled'").bind(plan.parent_account_id).first<{ email: string }>())?.email ?? null;
}

/** Emails 24, 25 and 26: the player first (their own wording), then the payer and the parent (the copy wording). One entry per address. */
export async function offerTargets(database: D1Database, plan: PlanRow): Promise<MailTarget[]> {
  return recipients([{ audience: "player", to: plan.player_email }, { audience: "payer", to: plan.payer_email }, { audience: "parent", to: await parentAddress(database, plan) }]);
}
/** Emails 28 and 30: the payer when someone else pays, else the player. */
export const paymentTarget = (plan: PlanRow): MailTarget[] => recipients([payerIsSeparate(plan) ? { audience: "payer", to: plan.payer_email } : { audience: "player", to: plan.player_email }]);

/** The offer is still unpaid with no proof, in the deadline given. Binds: the id, the date, the UTC deadline or null. */
export const unpaidOfferGuard = (id: string, expiresOn: string, deadlineAt: string | null): MailGuard => ({
  sql: `EXISTS (SELECT 1 FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id WHERE s.id = ? AND s.flow_version = 2 AND s.status IN ('awaiting_payment', 'card_requested', 'card_link_sent')
    AND p.funds_received_at IS NULL AND p.offer_expires_on = ? AND p.offer_deadline_at IS ? AND NOT EXISTS (SELECT 1 FROM plan_payments pp WHERE pp.submission_id = s.id AND pp.rejected_at IS NULL))`,
  binds: [id, expiresOn, deadlineAt],
});

/**
 * Email 24 to the player and the parent (the payer's reminder went already, under its own key). `event`: `<submission>:<deadline epoch>`, as the payer reminder's key.
 * Answers how many were claimed.
 */
export async function offerEndsSoonCopies(deps: FlowDeps, plan: PlanRow, input: { event: string; amountMinor: number; at: string; guard: MailGuard }): Promise<number> {
  const payer = normalAddress(plan.payer_email), targets = (await offerTargets(deps.database, plan)).filter(target => normalAddress(target.to) !== payer);
  const today = todayIn(deps.zone, (deps.now ?? Date.now)()), deadline = timedDeadlineDate(plan) ?? undefined;
  return sendOnce(deps.database, { email: "24", event: input.event, targets, at: input.at, guard: input.guard, deliver: target => sendLogged(deps, plan.submission_id, target.audience,
    payerReminderMail({ to: target.to, kind: "expiry", playerName: nameOf(plan), payer: target.audience !== "player", amount: euro(input.amountMinor), date: plan.offer_expires_on, baseUrl: deps.baseUrl, today, deadline,
      reference: plan.reference, program: packageLabel(plan.package) }), target.audience === "player" ? "reminder_expiry_player" : "reminder_expiry_parent") });
}

/**
 * Email 25 when an unpaid offer passes its deadline: once per deadline (`event`: `<submission>:<deadline epoch>`) and recipient. The reopen button and wording only while the
 * player can still ask (`reopenState` "available"). A copy names the city of the zone the reopen runs in (the player's country, as `reopenOnRequest` takes it). The guard re-checks that the offer is unpaid, with no proof, in the same deadline.
 */
export async function offerEndedMails(deps: FlowDeps, plan: PlanRow, input: { event: string; at: string }): Promise<number> {
  const canReopen = reopenState(plan) === "available", endedOn = timedDeadlineDate(plan) ?? playerDate(plan.offer_expires_on);
  return sendOnce(deps.database, { email: "25", event: input.event, targets: await offerTargets(deps.database, plan), at: input.at, guard: unpaidOfferGuard(plan.submission_id, plan.offer_expires_on, plan.offer_deadline_at),
    deliver: target => sendLogged(deps, plan.submission_id, target.audience, offerEndedMail({ to: target.to, playerName: nameOf(plan), copy: target.audience !== "player", parent: target.audience === "parent", endedOn, canReopen, city: zoneCity(countryZone(plan.country)), baseUrl: deps.baseUrl }), "offer_ended") });
}

/**
 * Email 26 when `reopenOnRequest` reopened the offer: the new deadline (23:59 the day after the reopen in the player's zone), "your time" for the player and "{player first name}'s time ({city})" for a
 * copy. Once per new deadline and recipient; not if the plan is paid or a proof was sent before the send. Never throws.
 */
export async function offerReopenedMails(deps: FlowDeps, plan: PlanRow, deadline: { date: string; ms: number; zone: string }): Promise<number> {
  try {
    const at = new Date((deps.now ?? Date.now)()).toISOString(), deadlineAt = new Date(deadline.ms).toISOString();
    return await sendOnce(deps.database, { email: "26", event: `${plan.submission_id}:${Math.floor(deadline.ms / 1000)}`, targets: await offerTargets(deps.database, plan), at,
      guard: unpaidOfferGuard(plan.submission_id, deadline.date, deadlineAt),
      deliver: target => sendLogged(deps, plan.submission_id, target.audience, offerReopenedMail({ to: target.to, playerName: nameOf(plan), copy: target.audience !== "player",
        deadline: deadlineText(deadline.ms, deadline.zone, target.audience === "player" ? "player" : "copy", playerDate, nameOf(plan)), deadlineOn: deadline.date, amount: euro(dueOf(plan, 1)), reference: plan.reference, baseUrl: deps.baseUrl }), "offer_reopened") });
  } catch { console.error(JSON.stringify({ event: "offer_reopened_mail_failed" })); return 0; }
}

/** The recorded total of one instalment (EUR minor units), in SQL. Binds: the id. */
const recordedSql = (seq: number) => `(SELECT COALESCE(SUM(amount_minor), 0) FROM plan_payments WHERE submission_id = ? AND seq = ${seq} AND rejected_at IS NULL AND recorded_at IS NOT NULL)`;

/**
 * Email 30 after a payment was recorded (`record_payment`): the last instalment (2, or a Custom plan's last) paid in full (issue #344: recorded within the tolerance, or over).
 * Once per plan; the guard re-checks that it is still covered (the allowance of an accepted instalment counts). Issue #344: email 28 no longer goes here (owner decisions 6 and 7):
 * a short payment opens a funds reviewer task and `shortPaymentNotices` sends it. Never throws.
 */
export async function paymentRecordedMails(deps: FlowDeps, plan: PlanRow, input: { seq: number; accepted: boolean }): Promise<{ fullyPaid: number }> {
  const out = { fullyPaid: 0 };
  try {
    const database = deps.database, id = plan.submission_id, at = new Date((deps.now ?? Date.now)()).toISOString(), name = nameOf(plan), targets = paymentTarget(plan);
    const instalments = scheduleOf(plan)?.length ?? 2;
    if (input.seq >= 2 && input.seq === instalments && input.accepted) {
      const paid = (await database.prepare("SELECT COALESCE(SUM(amount_minor), 0) AS paid FROM plan_payments WHERE submission_id = ? AND rejected_at IS NULL AND recorded_at IS NOT NULL").bind(id).first<{ paid: number }>())?.paid ?? 0;
      out.fullyPaid = await sendOnce(database, { email: "30", event: `${id}:${input.seq}`, targets, at,
        guard: { sql: `EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ? AND next_seq = ? AND ${recordedSql(input.seq)} >= ${nextDueSql("payment_plans")})`, binds: [id, input.seq, id] },
        deliver: target => sendLogged(deps, id, target.audience, fullyPaidMail({ to: target.to, playerName: name, payer: target.audience !== "player", final: instalments >= 3, paid: euro(paid), program: packageLabel(plan.package),
          reference: plan.reference, baseUrl: deps.baseUrl }), "fully_paid") });
    }
  } catch { console.error(JSON.stringify({ event: "payment_recorded_mail_failed" })); }
  return out;
}

/**
 * Issue #594 (spec 4.3): a bank transfer short by more than the tolerance. At once, with no staff click: email 28 (small balance) to the player and to the payer (one copy when they
 * are one address), with the same reference, and the admin flag "Short payment over tolerance" with due, received and balance. Both are once per instalment and recorded total
 * (`<id>:<seq>:<total>`), so a retry sends and raises nothing twice, and a top-up that is still short is a new shortfall with its own email and flag. The guard re-checks that the
 * instalment's recorded total is still the one the email states (a further recording or a void before the send stops it). Answers how many emails were claimed. Never throws.
 */
export async function shortPaymentNotices(deps: FlowDeps, plan: PlanRow, input: { seq: number; dueMinor: number; eurMinor: number; currency: string | null }): Promise<number> {
  const id = plan.submission_id, event = `${id}:${input.seq}:${input.eurMinor}`;
  // Issue #594 (spec 4.3): the amounts and the balance are what the family sent at the locked rate (`judgedOf`); `eurMinor` is the booked total that keys and guards the send. Nothing goes out
  // (no flag, no email) when the booked total is no longer the one this task states (a stale task), or when the judged total is within the tolerance (a task an older release left open),
  // so a family is never chased for money it owes no more.
  let received: number;
  try {
    const now = await judgedOf(deps.database, plan, input.seq);
    if (now.recorded !== input.eurMinor || toleranceAccepts(now.judged, input.dueMinor, await readTolerance(deps.database))) return 0;
    received = now.judged;
  } catch { console.error(JSON.stringify({ event: "short_payment_judge_failed" })); return 0; }
  const balance = input.dueMinor - received;
  if (balance <= 0) return 0;
  try {
    await raiseAdminFlag(deps, { kind: "short_payment_over_tolerance", accountId: plan.player_account_id, submissionId: id, onceKey: `short_payment:${event}`,
      details: { due_minor: input.dueMinor, received_minor: received, balance_minor: balance } });
  } catch { console.error(JSON.stringify({ event: "short_payment_flag_failed" })); }
  try {
    const at = new Date((deps.now ?? Date.now)()).toISOString(), name = nameOf(plan);
    return await sendOnce(deps.database, { email: "28", event, at, targets: recipients([{ audience: "player", to: plan.player_email }, { audience: "payer", to: plan.payer_email }]),
      guard: { sql: `${recordedSql(input.seq)} = ?`, binds: [id, input.eurMinor] },
      deliver: target => sendLogged(deps, id, target.audience, smallBalanceMail({ to: target.to, playerName: name, payer: target.audience !== "player", due: euro(input.dueMinor), received: euro(received), balance: euro(balance),
        reference: plan.reference, converted: !!input.currency && input.currency !== "EUR", later: input.seq >= 2, baseUrl: deps.baseUrl }), "small_balance") });
  } catch { console.error(JSON.stringify({ event: "short_payment_mail_failed" })); return 0; }
}
