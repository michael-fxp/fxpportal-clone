import { addDays, euro, longDate, packageLabel, secondDueOn, todayIn } from "@/lib/payment-plan";
import { overdueMailGuard, secondNow, unsentKey } from "./second-payment";
import type { SecondState } from "./second-payment";
import { deadlinePassed, effectiveDeadlineMs, timedDeadlineDate } from "@/lib/letter-fields";
import { payerReminderMail, secondPaymentOverdueMail } from "@/lib/payment-flow-mail";
import { PROGRAM_PAUSE_DAYS } from "@/lib/opportunities";
import { playerDate } from "@/lib/dates";
import { raiseAdminFlag } from "./admin-flags";
import { launchedAt, recipients, sendOnce } from "./mail-once";
import type { FlagKind, PaymentScreenViewer, ReminderKind } from "@/lib/payment-flow-mail";
import { isGuardianRole } from "@/lib/portal-context";
import { SEND, fundsReviewers, ghlUnavailable, linkFlowContact, requestWhatsapp } from "./payment-flow-contact";
import type { WhatsappCheck, WhatsappResult, WhatsappTemplate } from "./payment-flow-contact";
import { FLOW_STATUSES_SQL, HELD_LETTER_SQL, REOPEN_DELAY_MS, SEND_LEASE_MS, activatePlan, reopenOnRequest, dueInput, dueOf, hasSecondPayment, loadPlan, nextDueSql, nameOf, payerIsSeparate, record, recordedMinor, secondPayment, sendLogged, welcomeDelivery, secondZone } from "./payment-flow";
import type { FlowDeps, PlanRow, WhatsappGiveUp } from "./payment-flow";
import { sendFlagNotice } from "./flag-notice";
import { processInvoices } from "./invoices";
import { offerEndedMails, offerEndsSoonCopies, shortPaymentNotices } from "./event-mails";
import { CONTACT_LINK_RESET_KINDS, CONTACT_LINK_RETRY_MS, countedFailureSql } from "@/lib/contact-link";
import { onboardStateOf } from "./onboard-by";
import { submissionNotFullyPaid } from "./plan-paid";
import { completedAccountSql } from "./migrated-access";
import { ONBOARDING_HREF, STAFF_ONBOARDING_BODY, onboardLockAlertTitle, onboardReminderBody, onboardReminderKind, onboardReminderMail, onboardReminderTitle } from "@/lib/onboard-by";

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
 * - The second split payment: payer reminders 7 days and 1 day before the due date (issue #361); the day after it (issue #599): `overdue_flag_at` (cleared when the payment is recorded, payment-flow.ts), the
 *   `second_payment_overdue` admin flag and email 8.2 to the player and the payer; 28 days after it, the `payment_28_days_overdue` flag (the program pause itself is computed by `requestLock`).
 *   A card request switches a split to pay in full, which ends the split reminders.
 * - Players whose live GHL contact could not be made at setup are retried.
 * - Activations a transient failure left unfinished (review round 2, item 1) are retried after 10 minutes; each activation send has its own key, so nothing goes twice.
 *   Round 3, item 2: oldest first and least-tried first; each attempt is counted. After ACTIVATION_MAX_ATTEMPTS failures, or at once on a permanent failure (the email belongs
 *   to a non-player account), the plan is no longer retried: an `activation_failed` event and an in-app notice to the funds reviewers. A stuck plan never blocks the others.
 * - Issue #176: the Confirmed Payment Invoices (invoices.ts) are issued or retried; without Zoho credentials they wait.
 * - Welcome deliveries left unfinished (round 3, item 3) are retried after 10 minutes; only the steps not yet completed are sent.
 *   Round 4, item 6: as activations: fewest attempts then oldest first, each attempt counted, given up after WELCOME_MAX_ATTEMPTS (`welcome_failed_at`, a `welcome_failed` event,
 *   a notice to the funds reviewers). Round 4, item 2: activation retries run in any new-flow status (a proof upload does not strand an unfinished setup).
 *   Round 4, item 5: a funds reviewer restarts a plan the job gave up on with "Retry setup emails" or "Retry welcome" at /approvals/[id].
 *   Issue #307: a try that only waited for an unreadable Welcome Pack is not counted, for up to 60 minutes after Funds received; then the emails go without it.
 * - Issue #185: a player's reopen request at least 25 minutes old reopens the offer (`reopenOnRequest`); with this job every 15 minutes the real wait is 25 to 40 minutes.
 */
export type JobCounts = { reminders: number; closerFlags: number; paymentScreenFlags: number; checkFlags: number; fundsFlags: number; cardFlags: number; expiredInvoiceFlags: number; secondExpiryFlags: number; secondReminders: number; overdue: number; programPauses: number; contacts: number; activations: number; activationFailures: number; welcomes: number; welcomeFailures: number; whatsappRetries: number; invoices: number; reopens: number; reminderCopies: number; offerEnded: number; shortBalances: number };
export const ACTIVATION_MAX_ATTEMPTS = 5;
export const WELCOME_MAX_ATTEMPTS = 5;
/** Issue #738: minimum wait after `payment_screen_shown` before alerting the submitting closer when no proof has been uploaded. */
export const PAYMENT_SCREEN_ALERT_DELAY_MS = 15 * 60_000;
/**
 * Review round 6, item 5: a try that failed while the player has no GHL contact (the WhatsApp request answered `no_contact`) is not counted toward the attempts: the contacts job
 * keeps retrying the link. After this long without a contact the plan is given up with `reason: "no_contact"` and its own reviewer notice.
 */
export const NO_CONTACT_GIVE_UP_MS = 24 * 3_600_000;
const NO_CONTACT_BODY = "No GHL contact is linked to this player, so the WhatsApp message could not be requested. Link the player's contact in GHL, then use";

const HOUR = 3_600_000, DAY = 24 * HOUR;
const UNPAID = "('awaiting_payment', 'card_requested', 'card_link_sent')";
/**
 * Issue #344 (PR B): money from Airwallex that is waiting for a person (an open deposit task) or for its conversion stops the payer's reminders, flags and offer-ended handling,
 * as a proof upload does. A short payment already recorded keeps its reminders, as for a short payment recorded by hand. Home reads it too, so it never asks for money that has
 * arrived (issue #762).
 */
export const depositWaitingSql = (alias: string) => `NOT EXISTS (SELECT 1 FROM payment_tasks t WHERE t.submission_id = ${alias}.id AND t.status = 'open' AND t.deposit_id IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM airwallex_deposits d WHERE d.submission_id = ${alias}.id AND d.state IN ('received', 'converting'))`;
const log = (event: string) => console.error(JSON.stringify({ event }));

/** A condition the claim re-checks in its own statement (review round 7, item 2): SQL and its binds. */
type Guard = { sql: string; binds: unknown[] };
/** Both guards must hold. */
const both = (a: Guard, b: Guard): Guard => ({ sql: `(${a.sql}) AND (${b.sql})`, binds: [...a.binds, ...b.binds] });

/**
 * Review round 8: the plan's state version, as one SQL value. Every condition a scheduled message depends on is in it: the submission's status and version, the plan's amounts,
 * split, card switch, dates and payer, every proof or payment part (upload, check, reject, void, record, amount) and every card request (action, first action, invoice, close).
 * Each job reads it in the same statement as the row it decides on, and each claim re-checks `<state> = <the value read>`: any write between the read and the claim (a card
 * request, a decline or return, a record, a void, a check, a reject, a new expiry date) cancels the send, and the next run decides again on fresh data. Being computed, it
 * changes on every such write without each writer bumping a counter. The job's own stamps (reminder and flag columns, attempts, the contact link) are not in it.
 * `idSql` is the SQL expression of the submission id (a column or `?`).
 */
const stateSql = (idSql: string) => `(SELECT json_array(fs.version, fs.status, fs.flow_version, fp.payment_option, fp.bt_price_minor, fp.split_first_minor, fp.split_second_minor,
  fp.split_due_date, fp.split_custom, fp.next_seq, fp.next_due_minor, fp.split_approved_at, fp.split_declined_at, fp.offer_expires_on, fp.activated_at, fp.invite_sent_at, fp.funds_received_at, fp.first_funds_on,
  fp.paid_in_full_card, fp.paid_in_full_at, fp.payer_name, fp.payer_email, fp.payer_whatsapp,
  (SELECT json_group_array(json_array(fx.id, fx.seq, fx.uploaded_at, fx.checked_at, fx.rejected_at, fx.voided_at, fx.recorded_at, fx.amount_minor)) FROM (SELECT * FROM plan_payments WHERE submission_id = fs.id ORDER BY id) fx),
  (SELECT json_group_array(json_array(fc.id, fc.action, fc.first_action_at, fc.invoice_url, fc.invoice_cancelled_at, fc.closed_at)) FROM (SELECT * FROM card_requests WHERE submission_id = fs.id ORDER BY id) fc),
  (SELECT json_array(fe.video_approved_at, fe.second_date_set_at, fe.second_reminders_off_at) FROM payment_plan_extras fe WHERE fe.submission_id = fs.id))
  FROM onboarding_submissions fs JOIN payment_plans fp ON fp.submission_id = fs.id WHERE fs.id = ${idSql})`;
/** The claim holds only while the plan's state is still the one the job read. Binds: the id, the state read. */
const sameState = (id: string, state: string): Guard => ({ sql: `${stateSql("?")} = ?`, binds: [id, state] });
/** Claims a send. True only for the one caller whose insert added the key (and, with a guard, only while the guard still holds when the insert runs). */
export async function claim(database: D1Database, key: string, at: string, guard?: Guard): Promise<boolean> {
  const result = guard
    ? await database.prepare(`INSERT INTO scheduled_sends(key, sent_at) SELECT ?, ? WHERE ${guard.sql} ON CONFLICT(key) DO NOTHING`).bind(key, at, ...guard.binds).run()
    : await database.prepare("INSERT INTO scheduled_sends(key, sent_at) VALUES (?, ?) ON CONFLICT(key) DO NOTHING").bind(key, at).run();
  return result.meta.changes === 1;
}

/**
 * Round 7, item 2: the unpaid reminders and the closer flag send only while the offer is still unpaid, with no proof waiting or recorded, no funds received, and the effective
 * deadline the job read (issue #152: the expiry date AND the UTC deadline, so a same-day time edit makes a stale email ineligible). Binds: the id, the date, the UTC deadline or null.
 */
const unpaidGuard = (id: string, expiresOn: string, deadlineAt: string | null): Guard => ({
  sql: `EXISTS (SELECT 1 FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id WHERE s.id = ? AND s.flow_version = 2 AND s.status IN ${UNPAID}
    AND p.funds_received_at IS NULL AND p.offer_expires_on = ? AND p.offer_deadline_at IS ? AND NOT EXISTS (SELECT 1 FROM plan_payments pp WHERE pp.submission_id = s.id AND pp.rejected_at IS NULL))`,
  binds: [id, expiresOn, deadlineAt],
});
/** Issue #738: the payment-screen closer alert sends only while `status = 'awaiting_payment'` (not card statuses), no prior proof row (including rejected), no funds, and no waiting Airwallex deposit. */
const awaitingPaymentGuard = (id: string, expiresOn: string, deadlineAt: string | null): Guard => ({
  sql: `EXISTS (SELECT 1 FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id WHERE s.id = ? AND s.flow_version = 2 AND s.status = 'awaiting_payment'
    AND p.funds_received_at IS NULL AND p.offer_expires_on = ? AND p.offer_deadline_at IS ? AND NOT EXISTS (SELECT 1 FROM plan_payments pp WHERE pp.submission_id = s.id)
    AND ${depositWaitingSql("s")})`,
  binds: [id, expiresOn, deadlineAt],
});
/** Issue #152: the expiry key's deadline part, colon-free (the WhatsApp retry job splits keys on ":"): the effective deadline in epoch seconds. */
const deadlineKey = (ms: number) => String(Math.floor(ms / 1000));
/** Round 7, item 2: the second-payment reminders send only while the plan is in Funds received, the second payment is still short, and no second proof waits. Binds: the id. */
const OWING_SQL = `s.id = ? AND s.flow_version = 2 AND s.status = 'funds_received'
    AND p.payment_option = 'split' AND p.paid_in_full_card = 0 AND p.paid_in_full_at IS NULL
    AND (SELECT COALESCE(SUM(pp.amount_minor), 0) FROM plan_payments pp WHERE pp.submission_id = s.id AND pp.seq = p.next_seq AND pp.rejected_at IS NULL AND pp.recorded_at IS NOT NULL) < ${nextDueSql("p")}`;
const secondGuard = (id: string): Guard => ({
  sql: `EXISTS (SELECT 1 FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id WHERE ${OWING_SQL}
    AND NOT EXISTS (SELECT 1 FROM plan_payments pp WHERE pp.submission_id = s.id AND pp.seq = p.next_seq AND pp.rejected_at IS NULL AND pp.recorded_at IS NULL))`,
  binds: [id],
});
/** Issue #599: the payment now payable is still short, whether or not a proof waits (a proof the team has not recorded yet does not stop the flags). */
const owingGuard = (id: string): Guard => ({ sql: `EXISTS (SELECT 1 FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id WHERE ${OWING_SQL})`, binds: [id] });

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
const reviewers = fundsReviewers;

/**
 * In-app notice and email to the audience of a flag, and the `flag_raised` event. Issue #447: the second expiry goes to the plan's closer and the active funds reviewers (deduped);
 * its event names each recipient and role in a `summary` line, so the evidence log shows who was told.
 */
async function raiseFlag(deps: FlowDeps, plan: PlanRow, kind: FlagKind, at: string, extra: { seq?: number; paymentId?: string; viewer?: PaymentScreenViewer } = {}, expiry?: { date: string; today: string; deadline?: string }) {
  const database = deps.database;
  const closerOnly = kind === "closer" || kind === "payment_screen_unpaid";
  const closers = closerOnly || kind === "second_expiry"
    ? (await database.prepare("SELECT id, email FROM account WHERE id = ? AND status = 'active'").bind(plan.submitted_by_user_id ?? "").all<{ id: string; email: string }>()).results : [];
  const funds = closerOnly ? [] : (await reviewers(database)).filter(row => !closers.some(closer => closer.id === row.id));
  const audience = [...closers.map(row => ({ ...row, as: "closer" as const })), ...funds.map(row => ({ ...row, as: "admin" as const }))];
  const name = nameOf(plan) || "A player";
  await sendFlagNotice(deps, { kind, name, href: `/approvals/${plan.submission_id}`, submissionId: plan.submission_id, seq: extra.seq, expiry, viewer: extra.viewer }, audience, at);
  const label = closerOnly ? "closer" : kind === "second_expiry" ? "closer_and_funds_reviewers" : "funds_reviewers";
  const summary = kind === "second_expiry"
    ? `Offer ended a second time. ${audience.length ? `Notice and email to ${audience.map(row => `${row.email} (${row.as === "closer" ? "closer" : "funds approver"})`).join(", ")}.` : "No active closer or funds approver to tell."}`
    : kind === "payment_screen_unpaid"
      ? audience.length
        ? extra.viewer === "guardian" ? "Closer alerted: parent/guardian opened the payment screen 15+ min ago with no proof uploaded." : "Closer alerted: player opened the payment screen 15+ min ago with no proof uploaded."
        : "Payment screen opened 15+ min ago with no proof uploaded. No active submitting closer to alert."
      : undefined;
  await record(deps, plan.submission_id, "flag_raised", { kind, audience: label, recipients: audience.length, ...(summary ? { summary } : {}), ...extra });
}

const REMINDER_TEMPLATE: Record<ReminderKind, WhatsappTemplate> = {
  "1d": "reminder_1d", "3d": "reminder_3d", expiry: "reminder_expiry", second_7d: "second_reminder_7d", second_2d: "second_reminder_2d", second_due: "second_reminder_due",
  // Issue #361: the 1-day copy uses the 2-day reminder's GHL template (it names the absolute due date), so no new GHL field or workflow is needed. Issue #758: so does the 3-day one.
  second_1d: "second_reminder_2d", second_3d: "second_reminder_2d",
};
/**
 * Issue #155 part B: what a reminder email said, recorded (internal `reminder_fingerprint` event, never in the review payload, the evidence export or the activity log) right
 * after the email went. Its WhatsApp copy, first try or retry, is sent only while the plan still matches it. `payer` is a SHA-256 of the payer phone's digits (the number
 * itself is not copied into the event); `mode` is the payment option and the card switch; `deadline` is the effective deadline in epoch seconds (1d, 3d, expiry) or the
 * due date (second payment); `date` is the date the email named (the offer date, or the due date), so a date edit that leaves a timed deadline alone still ends the copy.
 */
type Fingerprint = { waKey: string; payer: string; amountMinor: number; mode: string; deadline: string; date: string };
const FINGERPRINT = "reminder_fingerprint";
const hex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map(byte => byte.toString(16).padStart(2, "0")).join("");
const payerHash = async (phone: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(phone.replace(/\D/g, ""))));
const modeOf = (plan: Pick<PlanRow, "payment_option" | "paid_in_full_card">) => `${plan.payment_option}:${plan.paid_in_full_card ? 1 : 0}`;
/** The reminder's WhatsApp key: `<email key>:wa`; the 1-day and 3-day copies also hold the deadline (`reminder:1d:<id>:<epoch>:wa`), their email key has none. */
const waKeyOf = (kind: ReminderKind, key: string, deadline: string) => kind === "1d" || kind === "3d" ? `${key}:${deadline}:wa` : `${key}:wa`;
async function fingerprintOf(database: D1Database, submissionId: string, waKey: string): Promise<Fingerprint | null> {
  const row = await database.prepare(`SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = '${FINGERPRINT}' AND json_extract(detail_json, '$.waKey') = ? ORDER BY at DESC, rowid DESC LIMIT 1`)
    .bind(submissionId, waKey).first<{ detail_json: string }>();
  if (!row) return null;
  try { const value = JSON.parse(row.detail_json) as Fingerprint; return typeof value.amountMinor === "number" && value.payer && value.mode && value.deadline && value.date ? value : null; } catch { return null; }
}
/** The second payment still owed for the instalment now payable (after partial recordings). */
async function secondOwed(database: D1Database, plan: PlanRow): Promise<number> {
  const seq = plan.next_seq ?? 2;
  const { results: parts } = await database.prepare("SELECT seq, amount_minor, rejected_at, recorded_at FROM plan_payments WHERE submission_id = ? AND seq = ?").bind(plan.submission_id, seq)
    .all<{ seq: number; amount_minor: number | null; rejected_at: string | null; recorded_at: string | null }>();
  return (plan.next_due_minor ?? plan.split_second_minor ?? 0) - recordedMinor(parts, seq);
}
const holds = async (database: D1Database, guard: Guard) => !!(await database.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.binds).first());

/**
 * Issue #155 part B, the reminder rows of the pre-send check table, run with a fresh read and clock before the field write and again right before the tag add. Skips (closed for
 * good, `whatsapp_skipped`): `unverified` (no fingerprint), `paid` (funds in, a proof waiting, or the status moved on), `expired`, `terms_changed` (deadline or due date, amount
 * or mode, a card switch included), `stopped` (a second-payment copy the rule would not send now), `payer_changed`.
 */
async function reminderCheck(deps: FlowDeps, submissionId: string, kind: ReminderKind, waKey: string): Promise<WhatsappCheck> {
  const database = deps.database, fingerprint = await fingerprintOf(database, submissionId, waKey);
  if (!fingerprint) return { skip: "unverified" };
  const plan = await loadPlan(database, submissionId);
  if (!plan) return { skip: "unverified" };
  if (kind.startsWith("second_")) {
    if (modeOf(plan) !== fingerprint.mode) return { skip: "terms_changed" };
    if (!(await holds(database, secondGuard(submissionId)))) return { skip: "paid" };
    if (secondDueOn(dueInput(plan)) !== fingerprint.deadline || await secondOwed(database, plan) !== fingerprint.amountMinor) return { skip: "terms_changed" };
    // Issue #758: whatever stops the email since it went (reminders turned off, a hold or a pause, the program paused) stops its copy: the same rule, from the same facts.
    const second = await secondPayment(database, plan);
    if (!second || (await secondNow(database, plan, second, { zone: deps.zone, nowMs: (deps.now ?? Date.now)() })).stopped) return { skip: "stopped" };
  } else {
    if (!(await holds(database, unpaidGuard(submissionId, plan.offer_expires_on, plan.offer_deadline_at)))) return { skip: "paid" };
    const nowMs = (deps.now ?? Date.now)();
    if (deadlinePassed(plan, deps.zone, nowMs)) return { skip: "expired" };
    if (deadlineKey(effectiveDeadlineMs(plan, deps.zone)) !== fingerprint.deadline || plan.offer_expires_on !== fingerprint.date || modeOf(plan) !== fingerprint.mode || dueOf(plan, 1) !== fingerprint.amountMinor) return { skip: "terms_changed" };
  }
  if (await payerHash(plan.payer_whatsapp) !== fingerprint.payer) return { skip: "payer_changed" };
  return SEND;
}

/**
 * The WhatsApp copy of a reminder, to the payer's own GHL contact (issue #155 part B), with the emailed amount and date. The second-payment copy names the absolute due date.
 * Answers the request's result: `requested`, `stubbed` and `cancelled` close the `:wa` row.
 */
async function remindWhatsapp(deps: FlowDeps, plan: PlanRow, kind: ReminderKind, waKey: string): Promise<WhatsappResult> {
  const fingerprint = await fingerprintOf(deps.database, plan.submission_id, waKey);
  const second = kind.startsWith("second_"), amount = fingerprint ? euro(fingerprint.amountMinor) : "";
  const date = longDate(fingerprint?.date ?? (second ? "" : plan.offer_expires_on));
  return requestWhatsapp(deps, plan.submission_id, REMINDER_TEMPLATE[kind], { name: nameOf(plan), payerName: plan.payer_name, to: plan.payer_whatsapp, amount, date, paymentUrl: new URL("/player/payment", deps.baseUrl).href },
    { recipient: "payer", payerPhone: plan.payer_whatsapp, check: () => reminderCheck(deps, plan.submission_id, kind, waKey) });
}
const closesRow = (result: WhatsappResult) => result === "requested" || result === "stubbed" || result === "cancelled";
/**
 * A reminder to the payer: email (logged with its text) and the WhatsApp request through GHL, then the `reminder_sent` event. Review round 8, item 4: the WhatsApp copy has its
 * own key (`<key>:wa`, for 1d and 3d `<key>:<epoch>:wa`), completed only when the request went or was skipped; a failed copy leaves the key open and the `whatsapp` job retries
 * the copy alone (the email is never resent). Issue #155 part B: only an email that went gets a fingerprint and a `:wa` row; a failed or skipped email gets neither (a crash
 * between the email and the row misses the WhatsApp, accepted). `deadline`: the effective deadline in epoch seconds, or the second payment's due date.
 */
async function remind(deps: FlowDeps, plan: PlanRow, kind: ReminderKind, amountMinor: number, date: string, key: string, at: string, deadline: string) {
  const database = deps.database, separate = payerIsSeparate(plan), deadlineText = kind.startsWith("second_") ? undefined : timedDeadlineDate(plan) ?? undefined;
  const sent = await sendLogged(deps, plan.submission_id, "payer", payerReminderMail({ to: plan.payer_email, kind, playerName: nameOf(plan), payer: separate, amount: euro(amountMinor), date, baseUrl: deps.baseUrl, today: todayIn(kind.startsWith("second_") ? secondZone(plan, deps.zone) : deps.zone, (deps.now ?? Date.now)()), deadline: deadlineText, reference: plan.reference, program: packageLabel(plan.package) }), `reminder_${kind}`);
  const second = kind.startsWith("second_");
  // Issue #758: a claimed second-payment reminder counts as sent unless it is recorded here as not sent.
  if (!sent && second) await claim(database, unsentKey(key), at);
  if (sent) {
    const waKey = waKeyOf(kind, key, deadline);
    const fingerprint: Fingerprint = { waKey, payer: await payerHash(plan.payer_whatsapp), amountMinor, mode: modeOf(plan), deadline, date };
    await record(deps, plan.submission_id, FINGERPRINT, fingerprint);
    await database.prepare("INSERT INTO scheduled_sends(key, sent_at) VALUES (?, ?) ON CONFLICT(key) DO NOTHING").bind(waKey, at).run();
    if (closesRow(await remindWhatsapp(deps, plan, kind, waKey))) await database.prepare("UPDATE scheduled_sends SET completed_at = ? WHERE key = ?").bind(at, waKey).run();
  }
  // A second-payment reminder that did not go is no reminder (issue #758); `email_failed` or `email_skipped` is its record.
  if (sent || !second) await record(deps, plan.submission_id, "reminder_sent", { kind, recipient: "payer", date });
}
/**
 * Issue #599 (R3.1 spec 4.8), the day after a payment's due date: the team's `second_payment_overdue` flag, once per instalment and due date (the flag's once key; raising it again does
 * nothing). The amount is what is still due.
 */
async function raiseSecondOverdueFlag(deps: FlowDeps, plan: PlanRow, input: { seq: number; due: string; amountMinor: number }) {
  const id = plan.submission_id;
  const raised = await raiseAdminFlag(deps, { kind: "second_payment_overdue", submissionId: id, onceKey: `second_payment_overdue:${id}:${input.seq}:${input.due}`, details: { due_minor: input.amountMinor, was_due: playerDate(input.due) } })
    .catch(() => { log("overdue_flag_failed"); return null; });
  if (raised?.raised) await record(deps, id, "flag_raised", { kind: "second_payment_overdue", audience: "funds_reviewers", seq: input.seq });
}
/**
 * The flag above and email 8.2 (R3.1 spec 8.2) to the player and, when someone else pays, the payer (once per recipient, through the claim of mail-once.ts). The email goes only while
 * the instalment is still short and no proof waits to be recorded (`secondGuard`, checked again in the claim); the flag and the request pause do not wait for the proof.
 */
async function secondOverdueNotices(deps: FlowDeps, plan: PlanRow, input: { seq: number; due: string; amountMinor: number; at: string }) {
  await raiseSecondOverdueFlag(deps, plan, input);
  await secondOverdueEmail(deps, plan, input);
}
/** Email 8.2 alone. Safe to call on every run: the claim inserts its key only while `secondGuard` holds, in the same statement, so a skipped email is claimed by a later run once no proof waits. */
async function secondOverdueEmail(deps: FlowDeps, plan: PlanRow, input: { seq: number; due: string; amountMinor: number; at: string }) {
  const id = plan.submission_id, name = nameOf(plan), asRead = await overdueMailGuard(deps.database, plan, Date.parse(input.at));
  if (!asRead) return;
  await sendOnce(deps.database, { email: "8.2", event: `${id}:${input.seq}:${input.due}`, at: input.at, guard: both(secondGuard(id), asRead),
    targets: recipients([{ audience: "player", to: plan.player_email }, { audience: "payer", to: plan.payer_email }]),
    deliver: target => sendLogged(deps, id, target.audience === "player" ? "player" : "payer", secondPaymentOverdueMail({ to: target.to, playerName: name, payer: target.audience !== "player", amount: euro(input.amountMinor),
      dueOn: input.due, reference: plan.reference, baseUrl: deps.baseUrl }), "second_payment_overdue") });
}
/**
 * Issue #758: the staff task the rule asks for, once per plan and instalment however often the job runs (a task staff closed is not made again). The call to the payer
 * extends an open 28-day overdue flag instead of adding a task next to it; the "agree a date" task closes once there is a video or a date. `asRead` holds while the plan is
 * still as the job read it: a task is made only then, so a run that overlaps a new date does not bring back the old date's task.
 */
async function secondTasks(deps: FlowDeps, plan: PlanRow, seq: number, now: SecondState, at: string, asRead: Guard) {
  const database = deps.database, id = plan.submission_id, task = now.task;
  const close = (kind: string, outcome: string) => database.prepare("UPDATE payment_tasks SET status = 'done', outcome = ?, done_at = ? WHERE kind = ? AND submission_id = ? AND status = 'open'").bind(outcome, at, kind, id).run();
  /** At most one open task of a kind, and none when one was already made at or after `since`. */
  const open = async (kind: "second_date" | "call_payer", status: "open" | "done", since = "") => {
    const added = await database.prepare(`INSERT INTO payment_tasks(id, kind, submission_id, seq, due_minor, status, outcome, created_at, done_at) SELECT ?,?,?,?,?,?,?,?,?
      WHERE NOT EXISTS (SELECT 1 FROM payment_tasks WHERE kind = ? AND submission_id = ? AND seq = ? AND (status = 'open' OR created_at >= ?)) AND ${asRead.sql}`)
      .bind(crypto.randomUUID(), kind, id, seq, plan.next_due_minor ?? plan.split_second_minor, status, status === "done" ? "flagged" : null, at, status === "done" ? at : null, kind, id, seq, since, ...asRead.binds).run();
    if (added.meta.changes === 1) await record(deps, id, "payment_task_opened", { task: kind, seq });
  };
  // One for the plan. It stays until there is a date or the balance is paid: the sweeps in the job.
  if (task === "second_date") await open("second_date", "open");
  // A call is for one due date. One opened before this date's reminders began (or with none yet) is from a date that has moved: it closes, and never joins this date's flag.
  await database.prepare("UPDATE payment_tasks SET status = 'done', outcome = 'date_set', done_at = ?1 WHERE kind = 'call_payer' AND submission_id = ?2 AND status = 'open' AND (?3 IS NULL OR created_at < ?3)")
    .bind(at, id, now.seriesFrom).run();
  const since = now.seriesFrom ?? "";
  const flag = await database.prepare("SELECT id FROM admin_flags WHERE kind = 'payment_28_days_overdue' AND submission_id = ? AND resolved_at IS NULL").bind(id).first<{ id: string }>();
  const waiting = await database.prepare("SELECT 1 FROM payment_tasks WHERE kind = 'call_payer' AND submission_id = ? AND status = 'open'").bind(id).first();
  if (flag && (task === "call_payer" || waiting)) {
    await database.prepare("UPDATE admin_flags SET details_json = json_set(details_json, '$.next_step', 'Call the payer') WHERE id = ?").bind(flag.id).run();
    await open("call_payer", "done", since);
    await close("call_payer", "flagged");
  } else if (task === "call_payer") await open("call_payer", "open", since);
}

/** Round 8, item 4: a reminder's WhatsApp copy is retried for this long after the reminder; then it is given up (`whatsapp_given_up` event). */
export const WHATSAPP_RETRY_MS = 24 * 3_600_000;

/** Claims the key, stamps the column (when given) and runs the send. A failed send is logged; the key stays claimed. */
async function once(deps: FlowDeps, key: string, at: string, stamp: D1PreparedStatement | null, send: () => Promise<void>, guard?: Guard): Promise<boolean> {
  if (!(await claim(deps.database, key, at, guard))) return false;
  if (stamp) await stamp.run().catch(() => log("payment_job_stamp_failed"));
  try { await send(); } catch { log("payment_job_send_failed"); }
  return true;
}

type UnpaidRow = { id: string; state: string; status: string; invite_sent_at: string | null; activated_at: string; offer_expires_on: string; offer_deadline_at: string | null; reminder_1d_at: string | null; reminder_3d_at: string | null; reminder_expiry_at: string | null; closer_flag_at: string | null };

/**
 * Stops the activation retries for a plan (round 3, item 2): the stamp is the claim; then the `activation_failed` evidence event and an in-app notice to the funds reviewers.
 */
async function activationFailed(deps: FlowDeps, submissionId: string, at: string, reason: string, attempts: number): Promise<boolean> {
  // Round 8, item 5: a give-up while the production GHL settings cannot be read is an outage, recorded as such.
  if (reason === "retries_exhausted" && await ghlUnavailable(deps)) reason = "ghl_unavailable";
  const database = deps.database;
  const results = await database.batch([
    database.prepare("UPDATE payment_plans SET activation_failed_at = ? WHERE submission_id = ? AND activated_at IS NULL AND activation_failed_at IS NULL").bind(at, submissionId),
    database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'activation_failed',NULL,? WHERE EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ? AND activation_failed_at = ?)")
      .bind(crypto.randomUUID(), submissionId, at, JSON.stringify({ reason, attempts }), submissionId, at),
  ]);
  if (results[0].meta.changes !== 1) return false;
  const plan = await loadPlan(database, submissionId), audience = await reviewers(database), name = (plan && nameOf(plan)) || "A player";
  const body = reason === "no_contact" ? `${NO_CONTACT_BODY} Retry setup emails on the registration.`
    : reason === "ghl_unavailable" ? "GHL could not be reached (its settings could not be read), so the setup could not be finished after several tries. When GHL is back, use Retry setup emails on the registration."
    : reason === "not_player_account" ? "The player's email belongs to a staff account, so no player account was made. Fix the email, then use Retry setup emails on the registration."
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
  const body = reason === "no_contact" ? `${NO_CONTACT_BODY} Retry welcome on the registration.` : "The You're in email or the WhatsApp request could not be sent after several tries. Check the email address and the mail service, then use Retry welcome on the registration.";
  if (audience.length) await database.batch(audience.map(row => database.prepare("INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), row.id, "payment_welcome_failed", `Welcome not sent for ${name}`, body, `/approvals/${submissionId}`, at)));
  else log("payment_flag_no_recipient");
  return true;
}

/** Every job once. Each job is independent: one failing does not stop the others. */
export async function runPaymentJobs(deps: FlowDeps): Promise<JobCounts> {
  const database = deps.database, nowMs = (deps.now ?? Date.now)(), at = new Date(nowMs).toISOString(), today = todayIn(deps.zone, nowMs);
  const counts: JobCounts = { reminders: 0, closerFlags: 0, paymentScreenFlags: 0, checkFlags: 0, fundsFlags: 0, cardFlags: 0, expiredInvoiceFlags: 0, secondExpiryFlags: 0, secondReminders: 0, overdue: 0, programPauses: 0, contacts: 0, activations: 0, activationFailures: 0, welcomes: 0, welcomeFailures: 0, whatsappRetries: 0, invoices: 0, reopens: 0, reminderCopies: 0, offerEnded: 0, shortBalances: 0 };
  // Round 8: loaded fresh for each row, after the row and its state were read (a plan cached by an earlier job could be older than the state its claim checks).
  const planOf = (id: string) => loadPlan(database, id);
  const job = async (name: string, work: () => Promise<void>) => { try { await work(); } catch { log(`payment_job_${name}_failed`); } };
  // Round 6, item 5: a failed try while the contact is still missing is uncounted (the attempt is given back).
  const contactMissing = async (id: string) => !!(await database.prepare("SELECT 1 FROM onboarding_submissions WHERE id = ? AND ghl_contact_id IS NULL").bind(id).first());

  // Unpaid offers: payer reminders, the closer flag, the open card link at expiry. Round 10: they start once the set-password email went out (`invite_sent_at`),
  // even if another setup step (the letter, a WhatsApp copy) is still unfinished, so a partial setup never silences them (criterion 15).
  await job("unpaid", async () => {
    const { results } = await database.prepare(`SELECT s.id, ${stateSql("s.id")} AS state, s.status, p.invite_sent_at, p.activated_at, p.offer_expires_on, p.offer_deadline_at, p.reminder_1d_at, p.reminder_3d_at, p.reminder_expiry_at, p.closer_flag_at
      FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id WHERE s.flow_version = 2 AND s.status IN ${UNPAID} AND (p.activated_at IS NOT NULL OR p.invite_sent_at IS NOT NULL) AND p.funds_received_at IS NULL
      AND ${depositWaitingSql("s")}`).all<UnpaidRow>();
    // Issue #337 (PR B, decision 6): written on the first run of this job after the release, before any row is looked at; read on every later run.
    const offerEndedSince = Date.parse(await launchedAt(database, "25", at)), secondExpirySince = Date.parse(await launchedAt(database, "flag-second-expiry", at));
    for (const row of results) {
      const plan = await planOf(row.id);
      if (!plan) continue;
      const stamp = (column: string) => database.prepare(`UPDATE payment_plans SET ${column} = ? WHERE submission_id = ? AND ${column} IS NULL`).bind(at, row.id);
      // Issue #152: one effective deadline (the UTC deadline, or the end of the date in the business zone for a date-only plan).
      const deadlineMs = effectiveDeadlineMs(row, deps.zone), epoch = deadlineKey(deadlineMs);
      if (nowMs >= deadlineMs) {
        // Item 6: the offer ended. A Card link sent with its invoice still open goes to the admins to cancel; nothing else is sent for an expired offer.
        if (row.status === "card_link_sent") {
          // Issue #180: or a staff-issued card link still open and not cancelled.
          const openSql = "(EXISTS (SELECT 1 FROM card_requests WHERE submission_id = ? AND closed_at IS NULL AND invoice_url IS NOT NULL AND invoice_cancelled_at IS NULL) OR EXISTS (SELECT 1 FROM card_links WHERE submission_id = ? AND closed_at IS NULL AND cancelled_at IS NULL))";
          const open = await database.prepare(`SELECT 1 WHERE ${openSql}`).bind(row.id, row.id).first();
          if (open && await once(deps, `flag:expired-invoice:${row.id}:${row.offer_deadline_at ? epoch : row.offer_expires_on}`, at, null, () => raiseFlag(deps, plan, "expired_invoice", at), both(sameState(row.id, row.state), {
            sql: openSql, binds: [row.id, row.id] }))) counts.expiredInvoiceFlags++;
        }
        // Issue #337 (PR B), email 25: once per deadline and recipient, only for a deadline at or after the first run of this sender (decision 6, no backfill). The claim
        // re-checks that the offer is still unpaid, with no proof, in this deadline.
        if (deadlineMs >= offerEndedSince) counts.offerEnded += await offerEndedMails(deps, plan, { event: `${row.id}:${epoch}`, at });
        // Issue #447 (R2 section 12): the reopened offer ended (its one reopen is used), unpaid and with no proof: one notice and email to the closer and the funds approvers,
        // once per deadline (a new date set by staff, then a later expiry, gets its own). Only for a deadline at or after this flag's first run (no backfill).
        if (plan.reopened_at && deadlineMs >= secondExpirySince && await once(deps, `flag:second-expiry:${row.id}:${epoch}`, at, null, () => raiseFlag(deps, plan, "second_expiry", at),
          both(unpaidGuard(row.id, row.offer_expires_on, row.offer_deadline_at), sameState(row.id, row.state)))) counts.secondExpiryFlags++;
        continue;
      }
      const guard = both(unpaidGuard(row.id, row.offer_expires_on, row.offer_deadline_at), sameState(row.id, row.state));
      const amount = dueOf(plan, 1), sentAt = Date.parse(row.invite_sent_at ?? row.activated_at);
      // The last 24 hours before the effective deadline (issue #152). The expiry reminder and the closer flag are keyed by the deadline (epoch seconds), so a time edit opens new
      // ones; an old date key for the same deadline (a plan from before #152) counts as already sent.
      const lastDay = nowMs >= deadlineMs - DAY;
      const fired = async (prefix: string) => !row.offer_deadline_at && !!(await database.prepare("SELECT 1 FROM scheduled_sends WHERE key = ?").bind(`${prefix}:${row.id}:${row.offer_expires_on}`).first());
      const expiryText = timedDeadlineDate(row) ?? undefined;
      if (!row.reminder_1d_at && nowMs >= sentAt + DAY && nowMs < sentAt + 3 * DAY
        && await once(deps, `reminder:1d:${row.id}`, at, stamp("reminder_1d_at"), () => remind(deps, plan, "1d", amount, row.offer_expires_on, `reminder:1d:${row.id}`, at, epoch), guard)) counts.reminders++;
      if (!row.reminder_3d_at && nowMs >= sentAt + 3 * DAY
        && await once(deps, `reminder:3d:${row.id}`, at, stamp("reminder_3d_at"), () => remind(deps, plan, "3d", amount, row.offer_expires_on, `reminder:3d:${row.id}`, at, epoch), guard)) counts.reminders++;
      if (lastDay && !(await fired("reminder:expiry")) && await once(deps, `reminder:expiry:${row.id}:${epoch}`, at, database.prepare("UPDATE payment_plans SET reminder_expiry_at = ? WHERE submission_id = ?").bind(at, row.id),
        () => remind(deps, plan, "expiry", amount, row.offer_expires_on, `reminder:expiry:${row.id}:${epoch}`, at, epoch), guard)) counts.reminders++;
      // Issue #337 (PR B), email 24 to the player and the parent too: in the same window, keyed by the same deadline, each claimed once (a run that crashed after the payer's
      // reminder still sends them on the next run, while the window and the offer hold).
      if (lastDay && !(await fired("reminder:expiry"))) counts.reminderCopies += await offerEndsSoonCopies(deps, plan, { event: `${row.id}:${epoch}`, amountMinor: amount, at, guard });
      if (lastDay && !(await fired("flag:closer")) && await once(deps, `flag:closer:${row.id}:${epoch}`, at, database.prepare("UPDATE payment_plans SET closer_flag_at = ? WHERE submission_id = ?").bind(at, row.id),
        () => raiseFlag(deps, plan, "closer", at, {}, { date: row.offer_expires_on, today, deadline: expiryText }), guard)) counts.closerFlags++;
    }
  });

  // Issue #738: alert the active submitting closer once when a player or linked parent/guardian opened the payment screen at least 15 minutes ago (at or after the rollout cutoff)
  // and still has not uploaded proof of payment, paid, switched to card, or let the offer expire.
  await job("paymentScreen", async () => {
    const paymentScreenSince = Date.parse(await launchedAt(database, "flag-payment-screen", at));
    const { results } = await database.prepare(`SELECT s.id, ${stateSql("s.id")} AS state, s.player_account_id, p.parent_account_id, p.offer_expires_on, p.offer_deadline_at,
        e.at AS shown_at, e.actor_user_id AS viewer_id, a.role AS viewer_role
      FROM onboarding_submissions s
      JOIN payment_plans p ON p.submission_id = s.id
      JOIN plan_events e ON e.id = (SELECT pe.id FROM plan_events pe WHERE pe.submission_id = s.id AND pe.kind = 'payment_screen_shown' ORDER BY pe.at ASC, pe.rowid ASC LIMIT 1)
      LEFT JOIN account a ON a.id = e.actor_user_id
      WHERE s.flow_version = 2 AND s.status = 'awaiting_payment' AND p.funds_received_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM plan_payments pp WHERE pp.submission_id = s.id)
        AND ${depositWaitingSql("s")}
        AND NOT EXISTS (SELECT 1 FROM scheduled_sends ss WHERE ss.key = 'flag:payment_screen:' || s.id)`)
      .all<{ id: string; state: string; player_account_id: string | null; parent_account_id: string | null; offer_expires_on: string; offer_deadline_at: string | null; shown_at: string; viewer_id: string | null; viewer_role: string | null }>();
    for (const row of results) {
      const shownMs = Date.parse(row.shown_at);
      if (!Number.isFinite(shownMs) || shownMs < paymentScreenSince || nowMs - shownMs < PAYMENT_SCREEN_ALERT_DELAY_MS) continue;
      if (deadlinePassed(row, deps.zone, nowMs)) continue;
      const plan = await planOf(row.id);
      if (!plan) continue;
      const viewer: PaymentScreenViewer = isGuardianRole(row.viewer_role) || (!!row.viewer_id && !!row.player_account_id && row.viewer_id !== row.player_account_id && row.viewer_id === row.parent_account_id) ? "guardian" : "player";
      const guard = both(awaitingPaymentGuard(row.id, row.offer_expires_on, row.offer_deadline_at), sameState(row.id, row.state));
      if (await once(deps, `flag:payment_screen:${row.id}`, at, null, () => raiseFlag(deps, plan, "payment_screen_unpaid", at, { viewer }), guard)) counts.paymentScreenFlags++;
    }
  });

  // Proofs: not checked in 24 hours, funds not received 3 days after the upload. Per payment; seq 1 only in Proof uploaded, seq 2 only in Funds received (never the card statuses).
  // A recorded proof still gets the funds flag while its payment is short (review item 2): the funds are not all in.
  await job("proofs", async () => {
    const { results } = await database.prepare(`SELECT pp.id, ${stateSql("pp.submission_id")} AS state, pp.submission_id, pp.seq, pp.uploaded_at, pp.checked_at, pp.check_flag_at, pp.funds_flag_at, pp.recorded_at FROM plan_payments pp JOIN onboarding_submissions s ON s.id = pp.submission_id
      WHERE s.flow_version = 2 AND pp.uploaded_at IS NOT NULL AND pp.rejected_at IS NULL AND (pp.check_flag_at IS NULL OR pp.funds_flag_at IS NULL)
      AND ((pp.seq = 1 AND s.status = 'proof_uploaded') OR (pp.seq >= 2 AND s.status = 'funds_received'))`)
      .all<{ id: string; state: string; submission_id: string; seq: number; uploaded_at: string; checked_at: string | null; check_flag_at: string | null; funds_flag_at: string | null; recorded_at: string | null }>();
    for (const row of results) {
      const plan = await planOf(row.submission_id), uploaded = Date.parse(row.uploaded_at);
      if (!plan) continue;
      if (row.recorded_at) {
        const { results: parts } = await database.prepare("SELECT seq, amount_minor, rejected_at, recorded_at FROM plan_payments WHERE submission_id = ? AND seq = ?").bind(row.submission_id, row.seq)
          .all<{ seq: number; amount_minor: number | null; rejected_at: string | null; recorded_at: string | null }>();
        // Issue #344: an instalment accepted within the tolerance or overridden counts as recorded in full (a closed earlier one, or the allowance on the one now payable).
        if (row.seq >= 2 && row.seq < (plan.next_seq ?? 2)) continue;
        if (recordedMinor(parts, row.seq) >= dueOf(plan, row.seq) - (row.seq >= 2 && row.seq === plan.next_seq ? plan.next_due_allowance_minor ?? 0 : 0)) continue;
      }
      const stamp = (column: string) => database.prepare(`UPDATE plan_payments SET ${column} = ? WHERE id = ? AND ${column} IS NULL`).bind(at, row.id);
      // Round 8: the proof is still open (not rejected; for the check flag, not checked or recorded) in the status the job read, and nothing changed since the read.
      const proofGuard = (unchecked: boolean): Guard => both(sameState(row.submission_id, row.state), { sql: `EXISTS (SELECT 1 FROM plan_payments pp JOIN onboarding_submissions s ON s.id = pp.submission_id
        WHERE pp.id = ? AND pp.rejected_at IS NULL AND ((pp.seq = 1 AND s.status = 'proof_uploaded') OR (pp.seq >= 2 AND s.status = 'funds_received'))${unchecked ? " AND pp.checked_at IS NULL AND pp.recorded_at IS NULL" : ""})`, binds: [row.id] });
      if (!row.checked_at && !row.recorded_at && !row.check_flag_at && nowMs >= uploaded + DAY
        && await once(deps, `flag:check:${row.id}`, at, stamp("check_flag_at"), () => raiseFlag(deps, plan, "check", at, { seq: row.seq, paymentId: row.id }), proofGuard(true))) counts.checkFlags++;
      if (!row.funds_flag_at && nowMs >= uploaded + 3 * DAY
        && await once(deps, `flag:funds:${row.id}`, at, stamp("funds_flag_at"), () => raiseFlag(deps, plan, "funds", at, { seq: row.seq, paymentId: row.id }), proofGuard(false))) counts.fundsFlags++;
    }
  });

  // Card requests with no action in 12 hours.
  await job("cards", async () => {
    const { results } = await database.prepare(`SELECT c.id, ${stateSql("c.submission_id")} AS state, c.submission_id FROM card_requests c JOIN onboarding_submissions s ON s.id = c.submission_id
      WHERE s.flow_version = 2 AND s.status = 'card_requested' AND c.closed_at IS NULL AND c.first_action_at IS NULL AND c.flag_at IS NULL AND c.requested_at <= ?`).bind(new Date(nowMs - 12 * HOUR).toISOString()).all<{ id: string; state: string; submission_id: string }>();
    for (const row of results) {
      const plan = await planOf(row.submission_id);
      // Round 8: the request is still open in Card requested with no first action, and nothing changed since the read.
      const guard = both(sameState(row.submission_id, row.state), { sql: `EXISTS (SELECT 1 FROM card_requests c JOIN onboarding_submissions s ON s.id = c.submission_id
        WHERE c.id = ? AND s.status = 'card_requested' AND c.closed_at IS NULL AND c.first_action_at IS NULL)`, binds: [row.id] });
      if (plan && await once(deps, `flag:card:${row.id}`, at, database.prepare("UPDATE card_requests SET flag_at = ? WHERE id = ? AND flag_at IS NULL").bind(at, row.id), () => raiseFlag(deps, plan, "card", at), guard)) counts.cardFlags++;
    }
  });

  // The second split payment: the reminder `secondPaymentNow` asks for (issue #361: 7 days and 1 day before the due date; issue #758: every 3 days once the video is approved) and its
  // staff tasks, then the late-payment notices the day after the due date and 28 days after it (issue #599).
  await job("second", async () => {
    const { results } = await database.prepare(`SELECT s.id, ${stateSql("s.id")} AS state, p.second_reminder_7d_at, p.second_reminder_2d_at, p.second_reminder_due_at, p.overdue_flag_at FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id
      WHERE s.flow_version = 2 AND s.status = 'funds_received' AND p.payment_option = 'split' AND p.paid_in_full_card = 0 AND p.paid_in_full_at IS NULL AND p.split_second_minor > 0
      AND (SELECT COALESCE(SUM(pp.amount_minor), 0) FROM plan_payments pp WHERE pp.submission_id = s.id AND pp.seq = p.next_seq AND pp.rejected_at IS NULL AND pp.recorded_at IS NOT NULL) < ${nextDueSql("p")}
      AND ${depositWaitingSql("s")}`)
      .all<{ id: string; state: string; second_reminder_7d_at: string | null; second_reminder_2d_at: string | null; second_reminder_due_at: string | null; overdue_flag_at: string | null }>();
    for (const row of results) {
      const plan = await planOf(row.id);
      if (!plan || !hasSecondPayment(plan)) continue;
      const second = await secondPayment(database, plan);
      if (!second) continue;
      // Issue #758: a plain Split's days are the player's.
      const today = todayIn(secondZone(plan, deps.zone), nowMs), due = secondDueOn(dueInput(plan));
      // Issue #174: the later instalment now payable (2 for a plain split); a Custom plan's next one opens when this one is recorded in full.
      const seq = plan.next_seq ?? 2;
      const { results: parts } = await database.prepare("SELECT seq, amount_minor, rejected_at, recorded_at FROM plan_payments WHERE submission_id = ? AND seq = ?").bind(row.id, seq)
        .all<{ seq: number; amount_minor: number | null; rejected_at: string | null; recorded_at: string | null }>();
      const stamp = (column: string) => database.prepare(`UPDATE payment_plans SET ${column} = ? WHERE submission_id = ? AND ${column} IS NULL`).bind(at, row.id);
      const amount = (plan.next_due_minor ?? plan.split_second_minor!) - recordedMinor(parts, seq);
      // Issue #599 (R3.1 spec 4.8 and 8.2): the day after the due date, once: `overdue_flag_at` (stored for the player list and the review; cleared when the payment is recorded in full), the
      // team's `second_payment_overdue` flag and email 8.2 to the player and the payer. This replaces the old flag at 4 days. Review round 2, item 3: the stamp is the claim and
      // re-checks the balance in the same statement, so a payment recorded after this job read the row is never flagged.
      if (due && !row.overdue_flag_at && today >= addDays(due, 1)) {
        const flagged = await database.prepare(`UPDATE payment_plans SET overdue_flag_at = ?, overdue_cleared_at = NULL WHERE submission_id = ? AND overdue_flag_at IS NULL AND paid_in_full_card = 0 AND paid_in_full_at IS NULL
          AND EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = payment_plans.submission_id AND status = 'funds_received' AND flow_version = 2)
          AND (SELECT COALESCE(SUM(pp.amount_minor), 0) FROM plan_payments pp WHERE pp.submission_id = payment_plans.submission_id AND pp.seq = payment_plans.next_seq AND pp.rejected_at IS NULL AND pp.recorded_at IS NOT NULL) < ${nextDueSql("payment_plans")}
          AND ${stateSql("payment_plans.submission_id")} = ?`)
          .bind(at, row.id, row.state).run();
        if (flagged.meta.changes === 1 && await once(deps, `flag:overdue:${row.id}:${seq}:${due}`, at, null, async () => {
          await record(deps, row.id, "overdue_set", { dueOn: due });
          await secondOverdueNotices(deps, plan, { seq, due, amountMinor: amount, at });
        })) counts.overdue++;
      } else if (due && row.overdue_flag_at && today >= addDays(due, 1) && await holds(database, owingGuard(row.id))) {
        // A plan the old job flagged at 4 days before this release has its stamp already, so the claim above never runs for it: the team's flag is raised here (once; no email, the player was told by the old one).
        await raiseSecondOverdueFlag(deps, plan, { seq, due, amountMinor: amount });
        // A plan this job flagged (its `flag:overdue` key exists) whose 8.2 email was skipped while a proof waited: send it now if no proof waits (once per recipient; repeated runs claim nothing).
        if (await database.prepare("SELECT 1 FROM scheduled_sends WHERE key = ?").bind(`flag:overdue:${row.id}:${seq}:${due}`).first()) await secondOverdueEmail(deps, plan, { seq, due, amountMinor: amount, at });
      }
      // After the late-payment notices, so that an 8.2 sent just now is today's message for the rule.
      const now = await secondNow(database, plan, second, { zone: deps.zone, nowMs });
      // A proof waiting to be recorded stops the reminders; a short recording does not (review item 2): the reminders ask for the amount still due.
      // A plan that already had the old 7-day, 2-day or due-day reminder gets no second copy (no duplicate in flight). The 1-day and 3-day reminders have no column (payment_plans is
      // at D1's 100-column limit): their keys alone make them once per due date, and once per day.
      const kind = now.reminder;
      if (due && kind && !(kind === "second_7d" && row.second_reminder_7d_at) && !(kind === "second_1d" && (row.second_reminder_2d_at || row.second_reminder_due_at))) {
        const key = `reminder:${kind}:${row.id}:${due}${kind === "second_3d" ? `:${today}` : ""}`;
        const guard = both(both(secondGuard(row.id), sameState(row.id, row.state)), now.asRead);
        if (await once(deps, key, at, kind === "second_7d" ? stamp("second_reminder_7d_at") : null, () => remind(deps, plan, kind, amount, due, key, at, due), guard)) counts.secondReminders++;
      }
      // Issue #599 (spec 4.8): 28 days late the program pauses fully (`requestLock` computes it from the due date, so it lifts the moment the balance is recorded) and the team gets
      // the flag "Payment 28 days overdue: send written end notice". Once per instalment and due date (the flag's once key); nothing ends automatically.
      if (due && today >= addDays(due, PROGRAM_PAUSE_DAYS) && await holds(database, owingGuard(row.id))) {
        const raised = await raiseAdminFlag(deps, { kind: "payment_28_days_overdue", submissionId: row.id, onceKey: `payment_28_days_overdue:${row.id}:${seq}:${due}`,
          details: { due_minor: amount, was_due: playerDate(due) } }).catch(() => { log("program_pause_flag_failed"); return null; });
        if (raised?.raised) {
          await record(deps, row.id, "program_paused", { dueOn: due, seq, days: PROGRAM_PAUSE_DAYS });
          await record(deps, row.id, "flag_raised", { kind: "payment_28_days_overdue", audience: "funds_reviewers", seq });
          counts.programPauses++;
        }
      }
      // Last, so a 28-day overdue flag raised just above takes the call to the payer with it.
      await secondTasks(deps, plan, seq, now, at, sameState(row.id, row.state));
    }
    // Issue #777: a date (set, or from the approval) answers "agree a date". Here and not per plan above, which waits while a deposit is open.
    await database.prepare(`UPDATE payment_tasks SET status = 'done', outcome = 'date_set', done_at = ? WHERE status = 'open' AND kind = 'second_date'
      AND EXISTS (SELECT 1 FROM payment_plans p LEFT JOIN payment_plan_extras x ON x.submission_id = p.submission_id
        WHERE p.submission_id = payment_tasks.submission_id AND (p.split_due_date IS NOT NULL OR x.video_approved_at IS NOT NULL))`).bind(at).run();
    // Issue #758: a balance paid by any route leaves nothing to follow up.
    await database.prepare(`UPDATE payment_tasks SET status = 'done', outcome = 'balance_paid', done_at = ? WHERE status = 'open' AND kind IN ('second_date', 'call_payer')
      AND EXISTS (SELECT 1 FROM onboarding_submissions s WHERE s.id = payment_tasks.submission_id AND s.status = 'funds_received')
      AND NOT EXISTS (SELECT 1 FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id WHERE ${OWING_SQL.replace("s.id = ?", "s.id = payment_tasks.submission_id")})`).bind(at).run();
  });

  // Live GHL contacts that failed at setup. Issue #355: not the ones whose retries stopped or that GHL refused (4xx) less than an hour ago (`linkContact` checks it again), so those never
  // fill the batch; the oldest failure first.
  await job("contacts", async () => {
    const resetAt = `COALESCE((SELECT MAX(r.at) FROM plan_events r WHERE r.submission_id = s.id AND r.kind IN (${CONTACT_LINK_RESET_KINDS.map(kind => `'${kind}'`).join(", ")})), '')`;
    const { results } = await database.prepare(`SELECT s.id FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id WHERE s.flow_version = 2 AND s.ghl_contact_id IS NULL
      AND p.activated_at IS NOT NULL AND s.status != 'rejected'
      AND NOT EXISTS (SELECT 1 FROM plan_events e WHERE e.submission_id = s.id AND e.kind = 'contact_link_stopped' AND e.at > ${resetAt})
      AND NOT EXISTS (SELECT 1 FROM plan_events e WHERE e.submission_id = s.id AND e.kind = 'contact_link_failed' AND ${countedFailureSql("e")} AND e.at > ?)
      ORDER BY p.activated_at, s.id LIMIT 20`).bind(new Date(nowMs - CONTACT_LINK_RETRY_MS).toISOString()).all<{ id: string }>();
    for (const row of results) if (await linkFlowContact(deps, row.id)) counts.contacts++;
  });

  // Unfinished activations (review round 2, item 1): eligible, not activated, saved more than 10 minutes ago (the setup call itself usually finishes it).
  // Round 3, item 2: least-tried and oldest first, attempts counted, given up after ACTIVATION_MAX_ATTEMPTS or a permanent failure. One plan failing does not stop the next.
  await job("activations", async () => {
    const { results } = await database.prepare(`SELECT p.submission_id AS id, p.created_at, p.split_approved_at FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id WHERE s.flow_version = 2 AND s.status IN ${FLOW_STATUSES_SQL}
      AND p.activated_at IS NULL AND p.activation_failed_at IS NULL AND p.split_declined_at IS NULL AND (p.split_custom = 0 OR p.split_approved_at IS NOT NULL) AND p.created_at <= ? AND NOT (${HELD_LETTER_SQL})
      ORDER BY p.activation_attempts, p.created_at, p.submission_id LIMIT 20`).bind(new Date(nowMs - 10 * 60_000).toISOString(), at, todayIn(deps.zone, nowMs)).all<{ id: string; created_at: string; split_approved_at: string | null }>();
    for (const row of results) {
      try {
        const attempt = await database.prepare(`UPDATE payment_plans AS p SET activation_attempts = activation_attempts + 1 WHERE submission_id = ? AND activated_at IS NULL AND activation_failed_at IS NULL AND split_declined_at IS NULL
          AND (split_custom = 0 OR split_approved_at IS NOT NULL) AND EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = p.submission_id AND flow_version = 2 AND status IN ${FLOW_STATUSES_SQL})
          AND NOT (${HELD_LETTER_SQL}) RETURNING activation_attempts`)
          .bind(row.id, at, todayIn(deps.zone, nowMs)).first<{ activation_attempts: number }>();
        if (!attempt) continue;
        const result = await activatePlan(deps, row.id);
        if (result === "activated") { counts.activations++; continue; }
        // Issue #155, item 2: at either bound, when only WhatsApp steps are open they close as given up and the setup completes; else the plan is given up as before.
        const giveUp = async (reason: WhatsappGiveUp, attempts: number) => {
          if ((result === "failed_no_contact" || result === "failed_whatsapp") && await activatePlan(deps, row.id, { giveUpWhatsapp: reason }) === "activated") { counts.activations++; return; }
          if (await activationFailed(deps, row.id, at, reason, attempts)) counts.activationFailures++;
        };
        // Round 7, item 4: only a try whose sole failure was the missing contact is given back; a mail failure keeps counting. The stored count is read back.
        if (result === "failed_no_contact" && await contactMissing(row.id)) {
          const back = await database.prepare("UPDATE payment_plans SET activation_attempts = activation_attempts - 1 WHERE submission_id = ? AND activation_attempts > 0 RETURNING activation_attempts").bind(row.id).first<{ activation_attempts: number }>();
          const since = await noContactSince(database, row.id, ["set_password", "acceptance_letter"], "activation_retried", row.split_approved_at ?? row.created_at);
          if (nowMs - since >= NO_CONTACT_GIVE_UP_MS) await giveUp("no_contact", back?.activation_attempts ?? 0);
          continue;
        }
        if (result === "blocked") { if (await activationFailed(deps, row.id, at, "not_player_account", attempt.activation_attempts)) counts.activationFailures++; }
        else if ((result === "failed" || result === "failed_no_contact" || result === "failed_whatsapp") && attempt.activation_attempts >= ACTIVATION_MAX_ATTEMPTS) await giveUp("retries_exhausted", attempt.activation_attempts);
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
        const attempt = await database.prepare("UPDATE payment_plans SET welcome_attempts = welcome_attempts + 1 WHERE submission_id = ? AND funds_received_at IS NOT NULL AND welcome_sent_at IS NULL AND welcome_failed_at IS NULL RETURNING welcome_attempts")
          .bind(row.id).first<{ welcome_attempts: number }>();
        if (!attempt) continue;
        const result = await welcomeDelivery(deps, row.id);
        if (result === "done") { counts.welcomes++; continue; }
        // Issue #155, item 2: as activations, a WhatsApp-only failure at either bound closes the WhatsApp as given up and the welcome completes.
        const giveUp = async (reason: WhatsappGiveUp, attempts: number) => {
          if ((result === "failed_no_contact" || result === "failed_whatsapp") && await welcomeDelivery(deps, row.id, { giveUpWhatsapp: reason }) === "done") { counts.welcomes++; return; }
          if (await welcomeFailed(deps, row.id, at, attempts, reason)) counts.welcomeFailures++;
        };
        // Issue #307: a try that only waited for an unreadable Welcome Pack is not counted (the attempt is given back). With this job every 15 minutes the plan is tried at about
        // 15, 30, 45 and 60 minutes after Funds received; from 60 minutes the emails go without the pack (welcome-pack.ts PACK_WAIT_MS), so the attempts cannot run out first.
        if (result === "failed_pack_wait") {
          await database.prepare("UPDATE payment_plans SET welcome_attempts = welcome_attempts - 1 WHERE submission_id = ? AND welcome_attempts > 0").bind(row.id).run();
          continue;
        }
        // Round 7, item 4: as activations, only a no-contact-only failure is given back; a mail or Welcome Pack failure keeps counting.
        if (result === "failed_no_contact" && await contactMissing(row.id)) {
          const back = await database.prepare("UPDATE payment_plans SET welcome_attempts = welcome_attempts - 1 WHERE submission_id = ? AND welcome_attempts > 0 RETURNING welcome_attempts").bind(row.id).first<{ welcome_attempts: number }>();
          const since = await noContactSince(database, row.id, ["youre_in"], "welcome_retried", row.funds_received_at);
          if (nowMs - since >= NO_CONTACT_GIVE_UP_MS) await giveUp("no_contact", back?.welcome_attempts ?? 0);
          continue;
        }
        if (attempt.welcome_attempts >= WELCOME_MAX_ATTEMPTS) await giveUp("retries_exhausted", attempt.welcome_attempts);
      } catch { log("payment_job_welcome_failed"); }
    }
  });

  // Round 8, item 4: reminder WhatsApp copies that failed (their `:wa` key is open and older than the lease). Only the copy is retried, after WHATSAPP_RETRY_MS it is given up.
  // Issue #155 part B: each try runs the reminder check (`reminderCheck`) against the fingerprint of the email it copies; a mismatch closes the copy as `whatsapp_skipped`.
  await job("whatsapp", async () => {
    // Item 6: 1-day and 3-day copies from before part B (`reminder:1d:<id>:wa`, no deadline in the key, no fingerprint) cannot be proven current: closed once as given up.
    // Rerunnable: only open rows are closed, and the event is written only by the run whose update closed the row.
    const { results: stale } = await database.prepare(`SELECT key FROM scheduled_sends WHERE completed_at IS NULL AND (key LIKE 'reminder:1d:%:wa' OR key LIKE 'reminder:3d:%:wa')
      AND length(key) - length(replace(key, ':', '')) = 3`).all<{ key: string }>();
    for (const row of stale) {
      const [, kind, id] = row.key.split(":") as [string, "1d" | "3d", string];
      const closed = await database.prepare("UPDATE scheduled_sends SET completed_at = ? WHERE key = ? AND completed_at IS NULL").bind(at, row.key).run();
      if (closed.meta.changes === 1) await record(deps, id, "whatsapp_given_up", { kind, template: REMINDER_TEMPLATE[kind], reason: "unverified_deadline" });
    }
    const lease = new Date(nowMs - SEND_LEASE_MS).toISOString();
    // The join to the email key strips `:wa`, and for 1d and 3d also `:<epoch>` (their email key is `reminder:1d:<id>`; both prefixes are 12 characters).
    const { results } = await database.prepare(`SELECT w.key, w.sent_at, m.sent_at AS first_at FROM scheduled_sends w JOIN scheduled_sends m ON m.key = CASE
        WHEN w.key LIKE 'reminder:1d:%' OR w.key LIKE 'reminder:3d:%' THEN substr(w.key, 1, 12) || substr(substr(w.key, 13), 1, instr(substr(w.key, 13), ':') - 1)
        ELSE substr(w.key, 1, length(w.key) - 3) END
      WHERE w.key LIKE 'reminder:%:wa' AND w.completed_at IS NULL AND w.sent_at <= ? ORDER BY w.sent_at LIMIT 20`).bind(lease).all<{ key: string; sent_at: string; first_at: string }>();
    for (const row of results) {
      try {
        const [, kind, id] = row.key.split(":") as [string, ReminderKind, string];
        const close = () => database.prepare("UPDATE scheduled_sends SET completed_at = ? WHERE key = ? AND completed_at IS NULL").bind(at, row.key).run();
        if (!(kind in REMINDER_TEMPLATE)) { await close(); continue; }
        if (nowMs - Date.parse(row.first_at) >= WHATSAPP_RETRY_MS) { if ((await close()).meta.changes === 1) await record(deps, id, "whatsapp_given_up", { kind, template: REMINDER_TEMPLATE[kind] }); continue; }
        // One run takes the row (its lease moves on); the check then decides on fresh data.
        const claimed = await database.prepare("UPDATE scheduled_sends SET sent_at = ? WHERE key = ? AND completed_at IS NULL AND sent_at = ?").bind(at, row.key, row.sent_at).run();
        if (claimed.meta.changes !== 1) continue;
        const plan = await planOf(id);
        if (!plan) { await close(); continue; }
        const result = await remindWhatsapp(deps, plan, kind, row.key);
        if (closesRow(result)) { await close(); if (result !== "cancelled") counts.whatsappRetries++; }
      } catch { log("payment_job_whatsapp_failed"); }
    }
  });

  // Issue #185: reopen requests 25 minutes old or more. The key holds the request time (epoch seconds), so a request cleared by a staff change and made again gets its own key.
  // The claim makes one run take a request; the reopen itself is conditional (`reopened_at IS NULL`), so it never happens twice. A rate failure, or a request no longer
  // answerable now, releases the key: the next run decides again (a failure never reopens at stale rates).
  await job("reopens", async () => {
    const { results } = await database.prepare(`SELECT s.id, p.reopen_requested_at FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id
      WHERE s.flow_version = 2 AND s.status IN ${UNPAID} AND p.funds_received_at IS NULL AND p.reopen_requested_at IS NOT NULL AND p.reopened_at IS NULL AND p.reopen_requested_at <= ?`)
      .bind(new Date(nowMs - REOPEN_DELAY_MS).toISOString()).all<{ id: string; reopen_requested_at: string }>();
    for (const row of results) {
      const key = `reopen:${row.id}:${deadlineKey(Date.parse(row.reopen_requested_at))}`;
      if (!(await claim(database, key, at))) continue;
      const result = await reopenOnRequest(deps, row.id).catch(() => "rates" as const);
      if (result === "reopened") counts.reopens++;
      else await database.prepare("DELETE FROM scheduled_sends WHERE key = ? AND sent_at = ?").bind(key, at).run();
    }
  });

  // Issue #176: the Confirmed Payment Invoices: new receipts, rows whose details or VAT tick came in, failed tries and abandoned claims. Without Zoho credentials they wait.
  await job("invoices", async () => { counts.invoices += await processInvoices(deps); });

  // Issue #594 (spec 4.3): email 28 and the admin flag go out the moment a payment is recorded short over the tolerance. A short payment task an older release left open (it was
  // asked for with Request balance, now gone) never had them: every run sends them for any open short payment task, once per instalment and recorded total (the same keys, so
  // a task that already has its email and flag sends and raises nothing again).
  await job("shortBalances", async () => {
    const { results } = await database.prepare(`SELECT id, submission_id, seq, eur_minor, due_minor, currency FROM payment_tasks t WHERE kind = 'short_payment' AND status = 'open' AND submission_id IS NOT NULL AND eur_minor IS NOT NULL AND due_minor IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM scheduled_sends WHERE instr(key, 'mail:28:' || t.submission_id || ':' || COALESCE(t.seq, 1) || ':' || t.eur_minor || ':') = 1) ORDER BY created_at`)
      .all<{ id: string; submission_id: string; seq: number | null; eur_minor: number; due_minor: number; currency: string | null }>();
    for (const row of results) {
      try {
        const plan = await planOf(row.submission_id);
        if (plan) counts.shortBalances += await shortPaymentNotices(deps, plan, { seq: row.seq ?? 1, dueMinor: row.due_minor, eurMinor: row.eur_minor, currency: row.currency });
      } catch { log("payment_job_short_balances_failed"); }
    }
  });

  console.log(JSON.stringify({ event: "payment_jobs_done", ...counts }));
  return counts;
}

/* ---------- Issue #276: the onboard-by countdown, reminders and the onboarding lock ---------- */

export type OnboardJobCounts = { onboardReminders: number; onboardLocks: number; onboardLifts: number };
type OnboardRow = { id: string; status: string; player_account_id: string; player_email: string; answers_json: string; offer_expires_on: string | null; offer_zone: string | null; profile_live_at: string | null };
/** A lock is open while its submission has more `onboarding_lock_started` rows than `onboarding_lock_lifted` rows. `?` binds the submission id twice. */
const LOCK_OPEN_SQL = `(SELECT COUNT(*) FROM plan_events WHERE submission_id = ? AND kind = 'onboarding_lock_started') > (SELECT COUNT(*) FROM plan_events WHERE submission_id = ? AND kind = 'onboarding_lock_lifted')`;

/**
 * Issue #276 (owner decision 25 Nov 2026: soft lock plus a staff alert), run by the same 15-minute cron as `runPaymentJobs`. For each player's newest new-flow registration:
 * - Reminders 7 days and 2 days before and on the onboard-by date (`offer_expires_on`, calendar days in the offer's zone), only for a paid player (Funds received) whose profile is not
 *   live yet (the Window ready score has not reached 100). One window each (`onboardReminderKind`). The in-app notice has a fixed id (`INSERT OR IGNORE`); only the run whose insert
 *   added it sends the email, so each reminder goes once.
 * - The day after the date, still not live: one `onboarding_lock_started` event and one in-app alert to the funds reviewers (else the Player Approvers), each with a fixed id.
 * - Once the lock no longer holds (live, a new date or no longer paid): one `onboarding_lock_lifted` event. The lock itself is computed (`requestLock`), so it lifts at once; the event
 *   follows within 15 minutes. Nothing about the payment or the plan changes.
 * - Issue #793: a completed player is left out until renewed: the server refuses the CV and footage these messages ask for.
 */
export async function runOnboardByJobs(deps: FlowDeps): Promise<OnboardJobCounts> {
  const database = deps.database, nowMs = (deps.now ?? Date.now)(), at = new Date(nowMs).toISOString();
  const counts: OnboardJobCounts = { onboardReminders: 0, onboardLocks: 0, onboardLifts: 0 };
  const { results } = await database.prepare(`SELECT s.id, s.status, s.player_account_id, s.player_email, s.answers_json, p.offer_expires_on, p.offer_zone, x.profile_live_at
    FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id LEFT JOIN payment_plan_extras x ON x.submission_id = s.id
    WHERE s.flow_version = 2 AND s.player_account_id IS NOT NULL AND NOT ${completedAccountSql("s.player_account_id")}
    AND s.id = (SELECT n.id FROM onboarding_submissions n WHERE n.player_account_id = s.player_account_id AND n.flow_version = 2 ORDER BY n.submitted_at DESC, n.rowid DESC LIMIT 1)
    AND ((s.status = 'funds_received' AND x.profile_live_at IS NULL) OR ${LOCK_OPEN_SQL.replaceAll("?", "s.id")})`).all<OnboardRow>();
  for (const row of results) {
    try {
      const state = onboardStateOf(row, deps.zone, nowMs), onboardBy = state.onboardBy ?? "";
      const kind = state.paid && !state.complete ? onboardReminderKind(state.days) : null;
      if (kind && state.days !== null) {
        // Issue #598 (spec 4.7): a plan not fully paid says outreach starts after full payment, in the notice and the email.
        const notFullyPaid = await submissionNotFullyPaid(database, row.id);
        const added = await database.prepare("INSERT OR IGNORE INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,?,?,?)")
          .bind(`onboard-reminder:${kind}:${row.id}:${onboardBy}`, row.player_account_id, "onboard_reminder", onboardReminderTitle(state.days), onboardReminderBody(onboardBy, notFullyPaid), ONBOARDING_HREF, at).run();
        if (added.meta.changes === 1) {
          counts.onboardReminders++;
          await sendLogged(deps, row.id, "player", onboardReminderMail({ to: row.player_email, playerName: nameOf(row), days: state.days, onboardBy, baseUrl: deps.baseUrl, notFullyPaid }), `onboard_reminder_${kind}`);
          await record(deps, row.id, "onboard_reminder_sent", { kind, onboardBy, days: state.days });
        }
      }
      if (state.overdue) {
        const started = await database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'onboarding_lock_started',NULL,? WHERE NOT (${LOCK_OPEN_SQL})`)
          .bind(crypto.randomUUID(), row.id, at, JSON.stringify({ reason: "onboarding_overdue", onboardBy }), row.id, row.id).run();
        if (started.meta.changes === 1) {
          counts.onboardLocks++;
          const audience = await reviewers(database), title = onboardLockAlertTitle(nameOf(row) || "A player");
          if (audience.length) await database.batch(audience.map(admin => database.prepare("INSERT OR IGNORE INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,?,?,?)")
            .bind(`onboard-lock:${row.id}:${onboardBy}:${admin.id}`, admin.id, "onboarding_overdue", title, STAFF_ONBOARDING_BODY, `/approvals/${row.id}`, at)));
          else log("onboard_lock_no_recipient");
        }
      } else {
        const lifted = await database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'onboarding_lock_lifted',NULL,? WHERE ${LOCK_OPEN_SQL}`)
          .bind(crypto.randomUUID(), row.id, at, JSON.stringify({ reason: state.complete ? "onboarding_complete" : !state.paid ? "not_paid" : "date_changed", onboardBy }), row.id, row.id).run();
        if (lifted.meta.changes === 1) counts.onboardLifts++;
      }
    } catch { log("onboard_job_failed"); }
  }
  return counts;
}
