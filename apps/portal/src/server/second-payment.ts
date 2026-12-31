import { secondDueOn, todayIn } from "@/lib/payment-plan";
import { secondPaymentNow } from "@/lib/second-payment";
import type { SecondFacts } from "@/lib/second-payment";
import { dueInput, payEarlyChosenAt, playerPlan, playerZone, scheduleOf, secondPayment, secondZone } from "./payment-flow";
import type { BusinessClock, PlanRow, SecondPayment } from "./payment-flow";
import type { MailGuard } from "./mail-once";

/*
 * Issue #758: the reminder keys are `reminder:second_7d:<id>:<due>` and `reminder:second_1d:<id>:<due>`; their WhatsApp copies end `:wa`. The 3-day reminders
 * (`reminder:second_3d:<id>:<due>:<day>`) ended with issue #908; the ones already sent still count as that day's message.
 */
const reminderPrefixes = (submissionId: string) => ["7d", "1d", "3d"].map(kind => `reminder:second_${kind}:${submissionId}:`);
/** The key that records that a claimed reminder did not go (its send failed or was skipped). Without it a claim counts as sent: a missed reminder is better than two (mail-once.ts). */
export const unsentKey = (key: string) => `unsent:${key}`;
/** The `scheduled_sends` rows whose key starts with one of the prefixes, WhatsApp copies and those that did not go aside. */
const sendRows = (prefixes: string[]) => ({
  sql: `FROM scheduled_sends c WHERE (${prefixes.map(() => "(key >= ? AND key < ? || '~')").join(" OR ")}) AND key NOT LIKE '%:wa'
    AND NOT EXISTS (SELECT 1 FROM scheduled_sends u WHERE u.key = 'unsent:' || c.key)`,
  binds: prefixes.flatMap(prefix => [prefix, prefix]),
});
/** The delivery events of the second-payment emails with these templates. */
const deliveredSql = (templates: string[]) => `kind = 'email_sent' AND json_extract(detail_json, '$.template') IN (${templates.map(template => `'${template}'`).join(",")})`;

/**
 * When the latest second-payment email to this plan's payer was claimed, delivered or asked for, as one SQL value: a reminder, email 8.2, the small-balance email of the second
 * payment, or the email about a rejected proof of it. A plain Split's payer gets one of these a day. Only reminders and 8.2 wait for that: the small-balance email and the
 * rejected-proof email answer something the payer did that day, so they go at once and only hold back a later reminder that day.
 */
function latestMessage(submissionId: string, options: { overdueEmail: boolean } = { overdueEmail: true }): MailGuard {
  const rows = sendRows([...reminderPrefixes(submissionId), ...(options.overdueEmail ? [`mail:8.2:${submissionId}:`] : []), `mail:28:${submissionId}:2:`]);
  const delivered = deliveredSql(["reminder_second_7d", "reminder_second_1d", "reminder_second_3d", ...(options.overdueEmail ? ["second_payment_overdue"] : [])]);
  return {
    sql: `(SELECT MAX(at) FROM (SELECT sent_at AS at ${rows.sql}
      UNION ALL SELECT at FROM plan_events WHERE submission_id = ? AND (${delivered} OR (kind = 'proof_rejected' AND json_extract(detail_json, '$.seq') >= 2))))`,
    binds: [...rows.binds, submissionId],
  };
}

/** An agreed hold on the day, or a paused player, of the registration `s`. Binds: the business day, twice (the day Check-ins dates a hold on). */
const HELD_SQL = `(EXISTS (SELECT 1 FROM checkin_holds h WHERE h.account_id = s.player_account_id AND h.ended_at IS NULL AND h.starts_on <= ? AND h.ends_on >= ?)
  OR EXISTS (SELECT 1 FROM player_pause p WHERE p.contact_id = s.ghl_contact_id AND p.resumed_at IS NULL)
  OR EXISTS (SELECT 1 FROM player_contacts c WHERE c.contact_id = s.ghl_contact_id AND c.status = 'paused'))`;

/** A 2-payment Split with no instalment schedule. */
export const plainSplit = (plan: Pick<PlanRow, "payment_option" | "schedule_json">) => plan.payment_option === "split" && !scheduleOf(plan);
const ALWAYS: MailGuard = { sql: "1", binds: [] };

/**
 * Issue #758: the stored facts of `secondPaymentNow` for one plan with a payment now payable (`secondPayment`), judged on the day it is on its clock (`secondZone`; `clock.zone`
 * for a Custom plan). A hold alone is judged on the day in `clock.zone`, the business zone, whatever the player's clock. The latest email already sent is read
 * off the job's own keys and the delivery events, so a second run of the job reads what the first one sent.
 *
 * `asRead` is what a reminder's claim re-checks in its own statement, so nothing that happened after this read gets past it: no other second-payment email since (two runs either
 * side of midnight claim different keys), and no hold or pause agreed since.
 */
export async function secondNow(database: D1Database, plan: PlanRow, second: SecondPayment, clock: BusinessClock) {
  const zone = secondZone(plan, clock.zone), today = todayIn(zone, clock.nowMs), holdDay = todayIn(clock.zone, clock.nowMs), due = dueInput(plan), id = plan.submission_id, plain = plainSplit(plan);
  const facts = await database.prepare(`SELECT
      EXISTS (SELECT 1 FROM player_videos v WHERE v.ghl_contact_id = s.ghl_contact_id AND (v.status = 'done' OR v.is_update = 1)) AS video_done,
      ${HELD_SQL} AS held
    FROM onboarding_submissions s WHERE s.id = ?`).bind(holdDay, holdDay, id).first<{ video_done: number; held: number }>();
  const latest = latestMessage(id), sentAt = (await database.prepare(`SELECT ${latest.sql} AS at`).bind(...latest.binds).first<{ at: string | null }>())?.at ?? null;
  const read: Omit<SecondFacts, "payEarly"> = {
    due, plain, paid: !!second.recordedAt, partPaid: !second.recordedAt && second.recordedMinor > 0,
    proof: second.uploadedAt ? "waiting" as const : second.rejection ? "rejected" as const : "none" as const,
    // A registration made since issue #758 needs its own approval: an older video of the same player is not this plan's.
    videoDone: !!plan.video_approved_at || (plan.second_due_rule === "older" && facts?.video_done === 1), dateSet: !!plan.second_date_set_at, remindersOff: !!plan.second_reminders_off_at, held: facts?.held === 1, today,
    lastSentOn: sentAt ? todayIn(zone, Date.parse(sentAt)) : null,
  };
  const now = secondPaymentNow({ ...read, payEarly: !!await payEarlyChosenAt(database, plan) });
  const asRead: MailGuard = plain ? {
    sql: `${latest.sql} IS ? AND EXISTS (SELECT 1 FROM onboarding_submissions s WHERE s.id = ? AND NOT ${HELD_SQL})`,
    binds: [...latest.binds, sentAt, id, holdDay, holdDay],
  } : ALWAYS;
  // `asked`: the card shows without the player's own choice to pay early (issue #762), so the payment is really asked for.
  return { ...now, asked: secondPaymentNow({ ...read, payEarly: false }).card, asRead, videoDone: read.videoDone };
}

/**
 * Issue #758: whether email 8.2 may go now, as the guard of its claim, or null to leave it to a later run: a plain Split's payer gets one second-payment email a day, and none
 * of these while the reminders are switched off. The guard refuses it when another such email was claimed or asked for, or the switch was used, meanwhile; 8.2's own rows are
 * left out of it, since the player's copy and the payer's are claimed one after the other. A hold or a pause does not stop 8.2. A Custom plan's 8.2 always goes.
 */
export async function overdueMailGuard(database: D1Database, plan: PlanRow, nowMs: number): Promise<MailGuard | null> {
  if (!plainSplit(plan)) return ALWAYS;
  if (plan.second_reminders_off_at) return null;
  const id = plan.submission_id, latest = latestMessage(id), others = latestMessage(id, { overdueEmail: false }), zone = playerZone(plan);
  const read = await database.prepare(`SELECT ${latest.sql} AS latest, ${others.sql} AS others`)
    .bind(...latest.binds, ...others.binds).first<{ latest: string | null; others: string | null }>();
  if (read?.latest && todayIn(zone, Date.parse(read.latest)) === todayIn(zone, nowMs)) return null;
  return {
    sql: `${others.sql} IS ? AND NOT EXISTS (SELECT 1 FROM payment_plan_extras WHERE submission_id = ? AND second_reminders_off_at IS NOT NULL)`,
    binds: [...others.binds, read?.others ?? null, id],
  };
}

/**
 * Issue #758: the player who just approved the video has a split's second payment to make, so the screen after it (and its YouTube link) is the payment step.
 */
export async function secondPaymentWaiting(database: D1Database, accountId: string): Promise<boolean> {
  const plan = await playerPlan(database, accountId), second = plan && await secondPayment(database, plan);
  return !!plan && !!second && !second.recordedAt && !second.uploadedAt && !scheduleOf(plan) && !!(secondDueOn(dueInput(plan)) || plan.video_approved_at);
}
