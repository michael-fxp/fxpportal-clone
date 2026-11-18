import { addDays, euro, longDate, offerExpired, secondDueOn, todayIn } from "@/lib/payment-plan";
import { payerReminderMail, staffFlagMail, flagBody, FLAG_TITLE } from "@/lib/payment-flow-mail";
import type { FlagKind, ReminderKind } from "@/lib/payment-flow-mail";
import { linkFlowContact, requestWhatsapp } from "./payment-flow-contact";
import type { WhatsappTemplate } from "./payment-flow-contact";
import { FLOW_STATUSES_SQL, activatePlan, dueOf, hasSecondPayment, loadPlan, nameOf, payerIsSeparate, record, recordedMinor, sendLogged, welcomeDelivery } from "./payment-flow";
import type { FlowDeps, PlanRow } from "./payment-flow";

/**
 * The scheduled jobs of the new payment flow (plan 0108, phase 3; acceptance criteria 14 to 17). `POST /api/payment-flow/cron` runs them, called by the ghl-contact-sync Worker.
 *
 * No duplicate sends (item 26): each message has a key (`reminder:1d:<submission>`, `flag:check:<payment>` and so on). A job first claims the key with
 * `INSERT INTO scheduled_sends ... ON CONFLICT DO NOTHING` and sends only when that insert changed one row; it then stamps the matching column. Two runs in a row, or at the same
 * time, send each message once. A run that fails after the claim does not resend (a missed message is preferred to a duplicate).
 *
 * - Payer reminders 1 day and 3 days after the set-password link and 24 hours before the offer ends; the closer flag 24 hours before the end (not the admins). Only in Awaiting payment,
 *   Card requested and Card link sent, before the offer ends: a proof upload (Proof uploaded) or Funds received stops them. The expiry keys hold the date, so a new date starts them again.
 * - Proof not checked in 24 hours and funds not received 3 days after the proof, per payment (the second split payment has its own). Never in the card statuses (no upload there).
 * - Card request with no action in 12 hours (Contact first counts as an action).
 * - Card link sent when the offer ends: the admins are told to cancel the invoice.
 * - The second split payment: payer reminders 7 days and 2 days before and on the due date; the overdue flag at 4 days (cleared when the payment is recorded, payment-flow.ts).
 *   A card request switches a split to pay in full, which ends the split reminders.
 * - Players whose live GHL contact could not be made at setup are retried.
 * - Activations a transient failure left unfinished (review round 2, item 1) are retried after 10 minutes; each activation send has its own key, so nothing goes twice.
 *   Round 3, item 2: oldest first and least-tried first; each attempt is counted. After ACTIVATION_MAX_ATTEMPTS failures, or at once on a permanent failure (the email belongs
 *   to a non-player account), the plan is no longer retried: an `activation_failed` event and an in-app notice to the funds reviewers. A stuck plan never blocks the others.
 * - Welcome deliveries left unfinished (round 3, item 3) are retried after 10 minutes; only the steps not yet completed are sent.
 *   Round 4, item 6: as activations: fewest attempts then oldest first, each attempt counted, given up after WELCOME_MAX_ATTEMPTS (`welcome_failed_at`, a `welcome_failed` event,
 *   a notice to the funds reviewers). Round 4, item 2: activation retries run in any new-flow status (a proof upload does not strand an unfinished setup).
 *   Round 4, item 5: a funds reviewer restarts a plan the job gave up on with "Retry setup emails" or "Retry welcome" at /approvals/[id].
 */
export type JobCounts = { reminders: number; closerFlags: number; checkFlags: number; fundsFlags: number; cardFlags: number; expiredInvoiceFlags: number; secondReminders: number; overdue: number; contacts: number; activations: number; activationFailures: number; welcomes: number; welcomeFailures: number };
export const ACTIVATION_MAX_ATTEMPTS = 5;
export const WELCOME_MAX_ATTEMPTS = 5;
/**
 * Review round 6, item 5: a try that failed while the player has no GHL contact (the WhatsApp request answered `no_contact`) is not counted toward the attempts: the contacts job
 * keeps retrying the link. After this long without a contact the plan is given up with `reason: "no_contact"` and its own reviewer notice.
 */
export const NO_CONTACT_GIVE_UP_MS = 24 * 3_600_000;
const NO_CONTACT_BODY = "No GHL contact is linked to this player, so the WhatsApp message could not be requested. Link the player's contact in GHL, then use";

const HOUR = 3_600_000, DAY = 24 * HOUR;
const UNPAID = "('awaiting_payment', 'card_requested', 'card_link_sent')";
const log = (event: string) => console.error(JSON.stringify({ event }));

/** A condition the claim re-checks in its own statement (review round 7, item 2): SQL and its binds. */
type Guard = { sql: string; binds: unknown[] };
/** Claims a send. True only for the one caller whose insert added the key (and, with a guard, only while the guard still holds when the insert runs). */
export async function claim(database: D1Database, key: string, at: string, guard?: Guard): Promise<boolean> {
  const result = guard
    ? await database.prepare(`INSERT INTO scheduled_sends(key, sent_at) SELECT ?, ? WHERE ${guard.sql} ON CONFLICT(key) DO NOTHING`).bind(key, at, ...guard.binds).run()
    : await database.prepare("INSERT INTO scheduled_sends(key, sent_at) VALUES (?, ?) ON CONFLICT(key) DO NOTHING").bind(key, at).run();
  return result.meta.changes === 1;
}

/**
 * Round 7, item 2: the unpaid reminders and the closer flag send only while the offer is still unpaid, with no proof waiting or recorded, no funds received, and the expiry
 * date the job read (a changed date never sends a stale reminder). Binds: the submission id, the expiry date.
 */
const unpaidGuard = (id: string, expiresOn: string): Guard => ({
  sql: `EXISTS (SELECT 1 FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id WHERE s.id = ? AND s.flow_version = 2 AND s.status IN ${UNPAID}
    AND p.funds_received_at IS NULL AND p.offer_expires_on = ? AND NOT EXISTS (SELECT 1 FROM plan_payments pp WHERE pp.submission_id = s.id AND pp.rejected_at IS NULL))`,
  binds: [id, expiresOn],
});
/** Round 7, item 2: the second-payment reminders send only while the plan is in Funds received, the second payment is still short, and no second proof waits. Binds: the id. */
const secondGuard = (id: string): Guard => ({
  sql: `EXISTS (SELECT 1 FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id WHERE s.id = ? AND s.flow_version = 2 AND s.status = 'funds_received'
    AND p.payment_option = 'split' AND p.paid_in_full_card = 0
    AND (SELECT COALESCE(SUM(pp.amount_minor), 0) FROM plan_payments pp WHERE pp.submission_id = s.id AND pp.seq = 2 AND pp.rejected_at IS NULL AND pp.recorded_at IS NOT NULL) < p.split_second_minor
    AND NOT EXISTS (SELECT 1 FROM plan_payments pp WHERE pp.submission_id = s.id AND pp.seq = 2 AND pp.rejected_at IS NULL AND pp.recorded_at IS NULL))`,
  binds: [id],
});

/**
 * Round 7, item 3: when the no-contact give-up timer starts. The first WhatsApp request (of these templates) that found no contact since the last reviewer retry; without one,
 * the fallback time (the split approval or the plan's creation for setup, Funds received for the welcome).
 */
async function noContactSince(database: D1Database, id: string, templates: readonly string[], retriedKind: string, fallback: string): Promise<number> {
  const row = await database.prepare(`SELECT MIN(at) AS at FROM plan_events WHERE submission_id = ? AND kind = 'whatsapp_requested' AND json_extract(detail_json, '$.result') = 'no_contact'
    AND json_extract(detail_json, '$.template') IN (${templates.map(() => "?").join(",")}) AND at > COALESCE((SELECT MAX(at) FROM plan_events WHERE submission_id = ? AND kind = ?), '')`)
    .bind(id, ...templates, id, retriedKind).first<{ at: string | null }>();
  return Date.parse(row?.at ?? fallback);
}

/** Active funds reviewers (else Player Approvers, as the proof alert does). */
async function reviewers(database: D1Database) {
  let { results } = await database.prepare("SELECT id, email FROM account WHERE role = 'admin' AND status = 'active' AND is_funds_reviewer = 1").all<{ id: string; email: string }>();
  if (!results.length) results = (await database.prepare("SELECT id, email FROM account WHERE role = 'admin' AND status = 'active' AND is_player_approver = 1").all<{ id: string; email: string }>()).results;
  return results;
}

/** In-app notice and email to the audience of a flag, and the `flag_raised` event. */
async function raiseFlag(deps: FlowDeps, plan: PlanRow, kind: FlagKind, at: string, extra: { seq?: number; paymentId?: string } = {}, expiry?: { date: string; today: string }) {
  const database = deps.database;
  const audience = kind === "closer"
    ? (await database.prepare("SELECT id, email FROM account WHERE id = ? AND status = 'active'").bind(plan.submitted_by_user_id ?? "").all<{ id: string; email: string }>()).results
    : await reviewers(database);
  const name = nameOf(plan) || "A player", href = `/approvals/${plan.submission_id}`, reviewUrl = new URL(href, deps.baseUrl).href;
  if (audience.length) await database.batch(audience.map(row => database.prepare("INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), row.id, `payment_flag_${kind}`, FLAG_TITLE[kind](name, extra.seq), flagBody(kind, expiry), href, at)));
  else log("payment_flag_no_recipient");
  for (const row of audience) await sendLogged(deps, plan.submission_id, kind === "closer" ? "closer" : "admin", staffFlagMail({ to: row.email, kind, playerName: name, reviewUrl, seq: extra.seq, expiry }), `flag_${kind}`);
  await record(deps, plan.submission_id, "flag_raised", { kind, audience: kind === "closer" ? "closer" : "funds_reviewers", recipients: audience.length, ...extra });
}

const REMINDER_TEMPLATE: Record<ReminderKind, WhatsappTemplate> = {
  "1d": "reminder_1d", "3d": "reminder_3d", expiry: "reminder_expiry", second_7d: "second_reminder_7d", second_2d: "second_reminder_2d", second_due: "second_reminder_due",
};
/** A reminder to the payer: email (logged with its text) and the WhatsApp request through GHL, then the `reminder_sent` event. */
async function remind(deps: FlowDeps, plan: PlanRow, kind: ReminderKind, amountMinor: number, date: string) {
  const name = nameOf(plan), separate = payerIsSeparate(plan);
  await sendLogged(deps, plan.submission_id, "payer", payerReminderMail({ to: plan.payer_email, kind, playerName: name, payer: separate, amount: euro(amountMinor), date, baseUrl: deps.baseUrl, today: todayIn(deps.zone, (deps.now ?? Date.now)()) }), `reminder_${kind}`);
  await requestWhatsapp(deps, plan.submission_id, REMINDER_TEMPLATE[kind], { name, payerName: plan.payer_name, to: plan.payer_whatsapp, amount: euro(amountMinor), date: longDate(date), paymentUrl: new URL("/player/payment", deps.baseUrl).href }, "payer");
  await record(deps, plan.submission_id, "reminder_sent", { kind, recipient: "payer", date });
}

/** Claims the key, stamps the column (when given) and runs the send. A failed send is logged; the key stays claimed. */
async function once(deps: FlowDeps, key: string, at: string, stamp: D1PreparedStatement | null, send: () => Promise<void>, guard?: Guard): Promise<boolean> {
  if (!(await claim(deps.database, key, at, guard))) return false;
  if (stamp) await stamp.run().catch(() => log("payment_job_stamp_failed"));
  try { await send(); } catch { log("payment_job_send_failed"); }
  return true;
}

type UnpaidRow = { id: string; status: string; invite_sent_at: string | null; activated_at: string; offer_expires_on: string; reminder_1d_at: string | null; reminder_3d_at: string | null; reminder_expiry_at: string | null; closer_flag_at: string | null };

/**
 * Stops the activation retries for a plan (round 3, item 2): the stamp is the claim; then the `activation_failed` evidence event and an in-app notice to the funds reviewers.
 */
async function activationFailed(deps: FlowDeps, submissionId: string, at: string, reason: string, attempts: number): Promise<boolean> {
  const database = deps.database;
  const results = await database.batch([
    database.prepare("UPDATE payment_plans SET activation_failed_at = ? WHERE submission_id = ? AND activated_at IS NULL AND activation_failed_at IS NULL").bind(at, submissionId),
    database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'activation_failed',NULL,? WHERE EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ? AND activation_failed_at = ?)")
      .bind(crypto.randomUUID(), submissionId, at, JSON.stringify({ reason, attempts }), submissionId, at),
  ]);
  if (results[0].meta.changes !== 1) return false;
  const plan = await loadPlan(database, submissionId), audience = await reviewers(database), name = (plan && nameOf(plan)) || "A player";
  const body = reason === "no_contact" ? `${NO_CONTACT_BODY} Retry setup emails on the registration.` : reason === "not_player_account" ? "The player's email belongs to a staff account, so no player account was made. Fix the email, then use Retry setup emails on the registration."
    : "The account, letter or set-password email could not be sent after several tries. Check the email address and the mail service, then use Retry setup emails on the registration.";
  if (audience.length) await database.batch(audience.map(row => database.prepare("INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), row.id, "payment_activation_failed", `Setup not sent for ${name}`, body, `/approvals/${submissionId}`, at)));
  else log("payment_flag_no_recipient");
  return true;
}

/** Stops the welcome retries for a plan (round 4, item 6), as `activationFailed`: the stamp is the claim, then the `welcome_failed` event and a notice to the funds reviewers. */
async function welcomeFailed(deps: FlowDeps, submissionId: string, at: string, attempts: number, reason: "retries_exhausted" | "no_contact" = "retries_exhausted"): Promise<boolean> {
  const database = deps.database;
  const results = await database.batch([
    database.prepare("UPDATE payment_plans SET welcome_failed_at = ? WHERE submission_id = ? AND welcome_sent_at IS NULL AND welcome_failed_at IS NULL").bind(at, submissionId),
    database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'welcome_failed',NULL,? WHERE EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ? AND welcome_failed_at = ?)")
      .bind(crypto.randomUUID(), submissionId, at, JSON.stringify({ reason, attempts }), submissionId, at),
  ]);
  if (results[0].meta.changes !== 1) return false;
  const plan = await loadPlan(database, submissionId), audience = await reviewers(database), name = (plan && nameOf(plan)) || "A player";
  const body = reason === "no_contact" ? `${NO_CONTACT_BODY} Retry welcome on the registration.` : "The You're in email, the Welcome Pack or the WhatsApp request could not be sent after several tries. Check the email address, the mail service and the Welcome Pack service, then use Retry welcome on the registration.";
  if (audience.length) await database.batch(audience.map(row => database.prepare("INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), row.id, "payment_welcome_failed", `Welcome not sent for ${name}`, body, `/approvals/${submissionId}`, at)));
  else log("payment_flag_no_recipient");
  return true;
}

/** Every job once. Each job is independent: one failing does not stop the others. */
export async function runPaymentJobs(deps: FlowDeps): Promise<JobCounts> {
  const database = deps.database, nowMs = (deps.now ?? Date.now)(), at = new Date(nowMs).toISOString(), today = todayIn(deps.zone, nowMs);
  const counts: JobCounts = { reminders: 0, closerFlags: 0, checkFlags: 0, fundsFlags: 0, cardFlags: 0, expiredInvoiceFlags: 0, secondReminders: 0, overdue: 0, contacts: 0, activations: 0, activationFailures: 0, welcomes: 0, welcomeFailures: 0 };
  const plans = new Map<string, PlanRow | null>();
  const planOf = async (id: string) => { if (!plans.has(id)) plans.set(id, await loadPlan(database, id)); return plans.get(id) ?? null; };
  const job = async (name: string, work: () => Promise<void>) => { try { await work(); } catch { log(`payment_job_${name}_failed`); } };
  // Round 6, item 5: a failed try while the contact is still missing is uncounted (the attempt is given back).
  const contactMissing = async (id: string) => !!(await database.prepare("SELECT 1 FROM onboarding_submissions WHERE id = ? AND ghl_contact_id IS NULL").bind(id).first());

  // Unpaid offers: payer reminders, the closer flag, the open card link at expiry.
  await job("unpaid", async () => {
    const { results } = await database.prepare(`SELECT s.id, s.status, p.invite_sent_at, p.activated_at, p.offer_expires_on, p.reminder_1d_at, p.reminder_3d_at, p.reminder_expiry_at, p.closer_flag_at
      FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id WHERE s.flow_version = 2 AND s.status IN ${UNPAID} AND p.activated_at IS NOT NULL AND p.funds_received_at IS NULL`).all<UnpaidRow>();
    for (const row of results) {
      const plan = await planOf(row.id);
      if (!plan) continue;
      const stamp = (column: string) => database.prepare(`UPDATE payment_plans SET ${column} = ? WHERE submission_id = ? AND ${column} IS NULL`).bind(at, row.id);
      if (offerExpired(row.offer_expires_on, deps.zone, nowMs)) {
        // Item 6: the offer ended. A Card link sent with its invoice still open goes to the admins to cancel; nothing else is sent for an expired offer.
        if (row.status === "card_link_sent") {
          const open = await database.prepare("SELECT 1 FROM card_requests WHERE submission_id = ? AND closed_at IS NULL AND invoice_url IS NOT NULL AND invoice_cancelled_at IS NULL").bind(row.id).first();
          if (open && await once(deps, `flag:expired-invoice:${row.id}:${row.offer_expires_on}`, at, null, () => raiseFlag(deps, plan, "expired_invoice", at))) counts.expiredInvoiceFlags++;
        }
        continue;
      }
      const guard = unpaidGuard(row.id, row.offer_expires_on);
      const amount = dueOf(plan, 1), sentAt = Date.parse(row.invite_sent_at ?? row.activated_at);
      // The last 24 hours: today + 24 hours is after the expiry date in the business time zone.
      const lastDay = todayIn(deps.zone, nowMs + DAY) > row.offer_expires_on;
      if (!row.reminder_1d_at && nowMs >= sentAt + DAY && nowMs < sentAt + 3 * DAY
        && await once(deps, `reminder:1d:${row.id}`, at, stamp("reminder_1d_at"), () => remind(deps, plan, "1d", amount, row.offer_expires_on), guard)) counts.reminders++;
      if (!row.reminder_3d_at && nowMs >= sentAt + 3 * DAY
        && await once(deps, `reminder:3d:${row.id}`, at, stamp("reminder_3d_at"), () => remind(deps, plan, "3d", amount, row.offer_expires_on), guard)) counts.reminders++;
      if (lastDay && await once(deps, `reminder:expiry:${row.id}:${row.offer_expires_on}`, at, database.prepare("UPDATE payment_plans SET reminder_expiry_at = ? WHERE submission_id = ?").bind(at, row.id),
        () => remind(deps, plan, "expiry", amount, row.offer_expires_on), guard)) counts.reminders++;
      if (lastDay && await once(deps, `flag:closer:${row.id}:${row.offer_expires_on}`, at, database.prepare("UPDATE payment_plans SET closer_flag_at = ? WHERE submission_id = ?").bind(at, row.id),
        () => raiseFlag(deps, plan, "closer", at, {}, { date: row.offer_expires_on, today }), guard)) counts.closerFlags++;
    }
  });

  // Proofs: not checked in 24 hours, funds not received 3 days after the upload. Per payment; seq 1 only in Proof uploaded, seq 2 only in Funds received (never the card statuses).
  // A recorded proof still gets the funds flag while its payment is short (review item 2): the funds are not all in.
  await job("proofs", async () => {
    const { results } = await database.prepare(`SELECT pp.id, pp.submission_id, pp.seq, pp.uploaded_at, pp.checked_at, pp.check_flag_at, pp.funds_flag_at, pp.recorded_at FROM plan_payments pp JOIN onboarding_submissions s ON s.id = pp.submission_id
      WHERE s.flow_version = 2 AND pp.uploaded_at IS NOT NULL AND pp.rejected_at IS NULL AND (pp.check_flag_at IS NULL OR pp.funds_flag_at IS NULL)
      AND ((pp.seq = 1 AND s.status = 'proof_uploaded') OR (pp.seq = 2 AND s.status = 'funds_received'))`)
      .all<{ id: string; submission_id: string; seq: 1 | 2; uploaded_at: string; checked_at: string | null; check_flag_at: string | null; funds_flag_at: string | null; recorded_at: string | null }>();
    for (const row of results) {
      const plan = await planOf(row.submission_id), uploaded = Date.parse(row.uploaded_at);
      if (!plan) continue;
      if (row.recorded_at) {
        const { results: parts } = await database.prepare("SELECT seq, amount_minor, rejected_at, recorded_at FROM plan_payments WHERE submission_id = ? AND seq = ?").bind(row.submission_id, row.seq)
          .all<{ seq: number; amount_minor: number | null; rejected_at: string | null; recorded_at: string | null }>();
        if (recordedMinor(parts, row.seq) >= dueOf(plan, row.seq)) continue;
      }
      const stamp = (column: string) => database.prepare(`UPDATE plan_payments SET ${column} = ? WHERE id = ? AND ${column} IS NULL`).bind(at, row.id);
      if (!row.checked_at && !row.check_flag_at && nowMs >= uploaded + DAY
        && await once(deps, `flag:check:${row.id}`, at, stamp("check_flag_at"), () => raiseFlag(deps, plan, "check", at, { seq: row.seq, paymentId: row.id }))) counts.checkFlags++;
      if (!row.funds_flag_at && nowMs >= uploaded + 3 * DAY
        && await once(deps, `flag:funds:${row.id}`, at, stamp("funds_flag_at"), () => raiseFlag(deps, plan, "funds", at, { seq: row.seq, paymentId: row.id }))) counts.fundsFlags++;
    }
  });

  // Card requests with no action in 12 hours.
  await job("cards", async () => {
    const { results } = await database.prepare(`SELECT c.id, c.submission_id FROM card_requests c JOIN onboarding_submissions s ON s.id = c.submission_id
      WHERE s.flow_version = 2 AND s.status = 'card_requested' AND c.closed_at IS NULL AND c.first_action_at IS NULL AND c.flag_at IS NULL AND c.requested_at <= ?`).bind(new Date(nowMs - 12 * HOUR).toISOString()).all<{ id: string; submission_id: string }>();
    for (const row of results) {
      const plan = await planOf(row.submission_id);
      if (plan && await once(deps, `flag:card:${row.id}`, at, database.prepare("UPDATE card_requests SET flag_at = ? WHERE id = ? AND flag_at IS NULL").bind(at, row.id), () => raiseFlag(deps, plan, "card", at))) counts.cardFlags++;
    }
  });

  // The second split payment: reminders 7 days and 2 days before and on the due date, the overdue flag at 4 days.
  await job("second", async () => {
    const { results } = await database.prepare(`SELECT s.id, p.second_reminder_7d_at, p.second_reminder_2d_at, p.second_reminder_due_at, p.overdue_flag_at FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id
      WHERE s.flow_version = 2 AND s.status = 'funds_received' AND p.payment_option = 'split' AND p.paid_in_full_card = 0 AND p.split_second_minor > 0
      AND (SELECT COALESCE(SUM(pp.amount_minor), 0) FROM plan_payments pp WHERE pp.submission_id = s.id AND pp.seq = 2 AND pp.rejected_at IS NULL AND pp.recorded_at IS NOT NULL) < p.split_second_minor`)
      .all<{ id: string; second_reminder_7d_at: string | null; second_reminder_2d_at: string | null; second_reminder_due_at: string | null; overdue_flag_at: string | null }>();
    for (const row of results) {
      const plan = await planOf(row.id);
      if (!plan || !hasSecondPayment(plan)) continue;
      const due = secondDueOn({ splitDueDate: plan.split_due_date, firstFundsOn: plan.first_funds_on });
      if (!due) continue;
      // A proof waiting to be recorded stops the reminders; a short recording does not (review item 2): the reminders ask for the amount still due.
      const { results: parts } = await database.prepare("SELECT seq, amount_minor, rejected_at, recorded_at FROM plan_payments WHERE submission_id = ? AND seq = 2").bind(row.id)
        .all<{ seq: number; amount_minor: number | null; rejected_at: string | null; recorded_at: string | null }>();
      const proofSent = parts.some(part => !part.rejected_at && !part.recorded_at);
      const stamp = (column: string) => database.prepare(`UPDATE payment_plans SET ${column} = ? WHERE submission_id = ? AND ${column} IS NULL`).bind(at, row.id);
      const amount = plan.split_second_minor! - recordedMinor(parts, 2);
      // One window each, so a late run sends only the reminder that is current; a proof already sent stops them.
      if (!proofSent) {
        const kind: ReminderKind | null = today >= addDays(due, -7) && today < addDays(due, -2) ? "second_7d" : today >= addDays(due, -2) && today < due ? "second_2d" : today >= due && today < addDays(due, 4) ? "second_due" : null;
        const column = kind === "second_7d" ? "second_reminder_7d_at" : kind === "second_2d" ? "second_reminder_2d_at" : "second_reminder_due_at";
        if (kind && !row[column as keyof typeof row] && await once(deps, `reminder:${kind}:${row.id}:${due}`, at, stamp(column), () => remind(deps, plan, kind, amount, due), secondGuard(row.id))) counts.secondReminders++;
      }
      // Item 10: the overdue flag at 4 days. Stored for the club presentation and Apply features; cleared when the second payment is recorded in full.
      // Review round 2, item 3: the stamp is the claim and re-checks the balance in the same statement, so a payment recorded after this job read the row is never flagged.
      if (!row.overdue_flag_at && today >= addDays(due, 4)) {
        const flagged = await database.prepare(`UPDATE payment_plans SET overdue_flag_at = ?, overdue_cleared_at = NULL WHERE submission_id = ? AND overdue_flag_at IS NULL AND paid_in_full_card = 0
          AND EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = payment_plans.submission_id AND status = 'funds_received' AND flow_version = 2)
          AND (SELECT COALESCE(SUM(pp.amount_minor), 0) FROM plan_payments pp WHERE pp.submission_id = payment_plans.submission_id AND pp.seq = 2 AND pp.rejected_at IS NULL AND pp.recorded_at IS NOT NULL) < split_second_minor`)
          .bind(at, row.id).run();
        if (flagged.meta.changes === 1 && await once(deps, `flag:overdue:${row.id}:${due}`, at, null, async () => {
          await record(deps, row.id, "overdue_set", { dueOn: due });
          await raiseFlag(deps, plan, "overdue", at, { seq: 2 });
        })) counts.overdue++;
      }
    }
  });

  // Live GHL contacts that failed at setup.
  await job("contacts", async () => {
    const { results } = await database.prepare(`SELECT s.id FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id WHERE s.flow_version = 2 AND s.ghl_contact_id IS NULL
      AND p.activated_at IS NOT NULL AND s.status != 'rejected' LIMIT 20`).all<{ id: string }>();
    for (const row of results) if (await linkFlowContact(deps, row.id)) counts.contacts++;
  });

  // Unfinished activations (review round 2, item 1): eligible, not activated, saved more than 10 minutes ago (the setup call itself usually finishes it).
  // Round 3, item 2: least-tried and oldest first, attempts counted, given up after ACTIVATION_MAX_ATTEMPTS or a permanent failure. One plan failing does not stop the next.
  await job("activations", async () => {
    const { results } = await database.prepare(`SELECT p.submission_id AS id, p.created_at, p.split_approved_at FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id WHERE s.flow_version = 2 AND s.status IN ${FLOW_STATUSES_SQL}
      AND p.activated_at IS NULL AND p.activation_failed_at IS NULL AND p.split_declined_at IS NULL AND (p.split_custom = 0 OR p.split_approved_at IS NOT NULL) AND p.created_at <= ?
      ORDER BY p.activation_attempts, p.created_at, p.submission_id LIMIT 20`).bind(new Date(nowMs - 10 * 60_000).toISOString()).all<{ id: string; created_at: string; split_approved_at: string | null }>();
    for (const row of results) {
      try {
        const attempt = await database.prepare("UPDATE payment_plans SET activation_attempts = activation_attempts + 1 WHERE submission_id = ? AND activated_at IS NULL AND activation_failed_at IS NULL RETURNING activation_attempts")
          .bind(row.id).first<{ activation_attempts: number }>();
        if (!attempt) continue;
        const result = await activatePlan(deps, row.id);
        if (result === "activated") { counts.activations++; continue; }
        // Round 7, item 4: only a try whose sole failure was the missing contact is given back; a mail failure keeps counting. The stored count is read back.
        if (result === "failed_no_contact" && await contactMissing(row.id)) {
          const back = await database.prepare("UPDATE payment_plans SET activation_attempts = activation_attempts - 1 WHERE submission_id = ? AND activation_attempts > 0 RETURNING activation_attempts").bind(row.id).first<{ activation_attempts: number }>();
          const since = await noContactSince(database, row.id, ["set_password", "acceptance_letter"], "activation_retried", row.split_approved_at ?? row.created_at);
          if (nowMs - since >= NO_CONTACT_GIVE_UP_MS && await activationFailed(deps, row.id, at, "no_contact", back?.activation_attempts ?? 0)) counts.activationFailures++;
          continue;
        }
        if (result === "blocked" || ((result === "failed" || result === "failed_no_contact") && attempt.activation_attempts >= ACTIVATION_MAX_ATTEMPTS)) {
          if (await activationFailed(deps, row.id, at, result === "blocked" ? "not_player_account" : "retries_exhausted", attempt.activation_attempts)) counts.activationFailures++;
        }
      } catch { log("payment_job_activation_failed"); }
    }
  });

  // Unfinished welcome deliveries (round 3, item 3): Funds received more than 10 minutes ago and `welcome_sent_at` not stamped. Only the open steps are sent.
  // Round 4, item 6: fewest attempts then oldest first, each attempt counted, given up after WELCOME_MAX_ATTEMPTS. One plan failing does not stop the next.
  await job("welcomes", async () => {
    const { results } = await database.prepare(`SELECT p.submission_id AS id, p.funds_received_at FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id WHERE s.flow_version = 2
      AND p.funds_received_at IS NOT NULL AND p.welcome_sent_at IS NULL AND p.welcome_failed_at IS NULL AND p.funds_received_at <= ?
      ORDER BY p.welcome_attempts, p.funds_received_at, p.submission_id LIMIT 20`)
      .bind(new Date(nowMs - 10 * 60_000).toISOString()).all<{ id: string; funds_received_at: string }>();
    for (const row of results) {
      try {
        const attempt = await database.prepare("UPDATE payment_plans SET welcome_attempts = welcome_attempts + 1 WHERE submission_id = ? AND welcome_sent_at IS NULL AND welcome_failed_at IS NULL RETURNING welcome_attempts")
          .bind(row.id).first<{ welcome_attempts: number }>();
        if (!attempt) continue;
        const result = await welcomeDelivery(deps, row.id);
        if (result === "done") { counts.welcomes++; continue; }
        // Round 7, item 4: as activations, only a no-contact-only failure is given back; a mail or Welcome Pack failure keeps counting.
        if (result === "failed_no_contact" && await contactMissing(row.id)) {
          const back = await database.prepare("UPDATE payment_plans SET welcome_attempts = welcome_attempts - 1 WHERE submission_id = ? AND welcome_attempts > 0 RETURNING welcome_attempts").bind(row.id).first<{ welcome_attempts: number }>();
          const since = await noContactSince(database, row.id, ["youre_in"], "welcome_retried", row.funds_received_at);
          if (nowMs - since >= NO_CONTACT_GIVE_UP_MS && await welcomeFailed(deps, row.id, at, back?.welcome_attempts ?? 0, "no_contact")) counts.welcomeFailures++;
          continue;
        }
        if (attempt.welcome_attempts >= WELCOME_MAX_ATTEMPTS && await welcomeFailed(deps, row.id, at, attempt.welcome_attempts)) counts.welcomeFailures++;
      } catch { log("payment_job_welcome_failed"); }
    }
  });

  console.log(JSON.stringify({ event: "payment_jobs_done", ...counts }));
  return counts;
}
