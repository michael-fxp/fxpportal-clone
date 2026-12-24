import { secondDueOn, todayIn } from "@/lib/payment-plan";
import { secondPaymentNow } from "@/lib/second-payment";
import { SEND_LEASE_MS, dueInput, playerPlan, playerZone, scheduleOf, secondPayment, secondZone } from "./payment-flow";
import type { BusinessClock, PlanRow, SecondPayment } from "./payment-flow";
import type { MailGuard } from "./mail-once";

/*
 * Issue #758: the reminder keys are `reminder:second_7d:<id>:<due>`, `reminder:second_1d:<id>:<due>` and `reminder:second_3d:<id>:<due>:<day>`; their WhatsApp copies end `:wa`.
 */
const reminderPrefixes = (submissionId: string) => ["7d", "1d", "3d"].map(kind => `reminder:second_${kind}:${submissionId}:`);
/** The `scheduled_sends` rows whose key starts with one of the prefixes, WhatsApp copies aside. */
const sendRows = (prefixes: string[]) => ({
  sql: `FROM scheduled_sends WHERE (${prefixes.map(() => "(key >= ? AND key < ? || '~')").join(" OR ")}) AND key NOT LIKE '%:wa'`,
  binds: prefixes.flatMap(prefix => [prefix, prefix]),
});

/**
 * When the latest second-payment email to this plan's payer was claimed or asked for, as one SQL value: a reminder, email 8.2, the small-balance email of the second payment, or
 * the email about a rejected proof of it. A plain Split's payer gets one of these a day.
 */
function latestMessage(submissionId: string, options: { overdueEmail: boolean } = { overdueEmail: true }): MailGuard {
  const rows = sendRows([...reminderPrefixes(submissionId), ...(options.overdueEmail ? [`mail:8.2:${submissionId}:`] : []), `mail:28:${submissionId}:2:`]);
  return {
    sql: `(SELECT MAX(at) FROM (SELECT sent_at AS at ${rows.sql}
      UNION ALL SELECT at FROM plan_events WHERE submission_id = ? AND kind = 'proof_rejected' AND json_extract(detail_json, '$.seq') >= 2))`,
    binds: [...rows.binds, submissionId],
  };
}

/** An agreed hold on the day, or a paused player, of the registration `s`. Binds: the business day, twice (the day Check-ins dates a hold on). */
const HELD_SQL = `(EXISTS (SELECT 1 FROM checkin_holds h WHERE h.account_id = s.player_account_id AND h.ended_at IS NULL AND h.starts_on <= ? AND h.ends_on >= ?)
  OR EXISTS (SELECT 1 FROM player_pause p WHERE p.contact_id = s.ghl_contact_id AND p.resumed_at IS NULL)
  OR EXISTS (SELECT 1 FROM player_contacts c WHERE c.contact_id = s.ghl_contact_id AND c.status = 'paused'))`;

const plainSplit = (plan: PlanRow) => plan.payment_option === "split" && !scheduleOf(plan);
const ALWAYS: MailGuard = { sql: "1", binds: [] };

/**
 * Issue #758: the stored facts of `secondPaymentNow` for one plan with a payment now payable (`secondPayment`), judged on the day it is on its clock (`secondZone`; `clock.zone`
 * for a Custom plan). The reminders already sent are read off the job's own keys, so a second run of the job reads what the first one sent. The 3-day series counts the delivered
 * ones (`completed_at`) and one that another run is sending now; a failed or skipped one is not of the series, so a later day tries again.
 *
 * `asRead` is what a reminder's claim re-checks in its own statement, so nothing that happened after this read gets past it: no other second-payment email since (two runs either
 * side of midnight claim different keys), and no hold or pause agreed since. `seriesFrom` is the day of the first 3-day reminder of this due date (null before it): what a call
 * task belongs to, so a new date starts a new one.
 */
export async function secondNow(database: D1Database, plan: PlanRow, second: SecondPayment, clock: BusinessClock) {
  const zone = secondZone(plan, clock.zone), today = todayIn(zone, clock.nowMs), holdDay = todayIn(clock.zone, clock.nowMs), due = dueInput(plan), id = plan.submission_id, plain = plainSplit(plan);
  const facts = await database.prepare(`SELECT
      EXISTS (SELECT 1 FROM player_videos v WHERE v.ghl_contact_id = s.ghl_contact_id AND (v.status = 'done' OR v.is_update = 1)) AS video_done,
      ${HELD_SQL} AS held
    FROM onboarding_submissions s WHERE s.id = ?`).bind(holdDay, holdDay, id).first<{ video_done: number; held: number }>();
  const latest = latestMessage(id), series = sendRows([`reminder:second_3d:${id}:${secondDueOn(due) ?? "none"}:`]);
  const sent = await database.prepare(`SELECT MIN(substr(key, -10)) AS first, MAX(substr(key, -10)) AS last, ${latest.sql} AS latest ${series.sql} AND (completed_at IS NOT NULL OR sent_at > ?)`)
    .bind(...latest.binds, ...series.binds, new Date(clock.nowMs - SEND_LEASE_MS).toISOString()).first<{ first: string | null; last: string | null; latest: string | null }>();
  const now = secondPaymentNow({
    due, plain, paid: !!second.recordedAt, partPaid: !second.recordedAt && second.recordedMinor > 0,
    proof: second.uploadedAt ? "waiting" as const : second.rejection ? "rejected" as const : "none" as const,
    videoDone: facts?.video_done === 1, dateSet: !!plan.second_date_set_at, remindersOff: !!plan.second_reminders_off_at, held: facts?.held === 1, today,
    sent: { first: sent?.first ?? null, last: sent?.last ?? null, any: sent?.latest ? todayIn(zone, Date.parse(sent.latest)) : null },
  });
  const asRead: MailGuard = plain ? {
    sql: `${latest.sql} IS ? AND EXISTS (SELECT 1 FROM onboarding_submissions s WHERE s.id = ? AND NOT ${HELD_SQL})`,
    binds: [...latest.binds, sent?.latest ?? null, id, holdDay, holdDay],
  } : ALWAYS;
  return { ...now, asRead, seriesFrom: sent?.first ?? null };
}
export type SecondState = Awaited<ReturnType<typeof secondNow>>;

/**
 * Issue #758: whether email 8.2 may go now, as the guard of its claim, or null to leave it to a later run: a plain Split's payer gets one second-payment email a day. The guard
 * refuses it when another such email was claimed or asked for meanwhile; 8.2's own rows are left out of it, since the player's copy and the payer's are claimed one after the
 * other. A Custom plan's 8.2 always goes.
 */
export async function overdueMailGuard(database: D1Database, plan: PlanRow, nowMs: number): Promise<MailGuard | null> {
  if (!plainSplit(plan)) return ALWAYS;
  const id = plan.submission_id, latest = latestMessage(id), others = latestMessage(id, { overdueEmail: false }), zone = playerZone(plan);
  const read = await database.prepare(`SELECT ${latest.sql} AS latest, ${others.sql} AS others`)
    .bind(...latest.binds, ...others.binds).first<{ latest: string | null; others: string | null }>();
  if (read?.latest && todayIn(zone, Date.parse(read.latest)) === todayIn(zone, nowMs)) return null;
  return { sql: `${others.sql} IS ?`, binds: [...others.binds, read?.others ?? null] };
}

/**
 * Issue #758: the player has a split's second payment to make now, so the screen after the approved video (and its YouTube link) is the payment step: there is a date for it, or
 * the video is approved (an older plan may still have no date; it is agreed with staff).
 */
export async function secondPaymentWaiting(database: D1Database, accountId: string): Promise<boolean> {
  const plan = await playerPlan(database, accountId), second = plan && await secondPayment(database, plan);
  if (!plan || !second || second.recordedAt || second.uploadedAt || scheduleOf(plan)) return false;
  const due = dueInput(plan);
  return !!(secondDueOn(due) || due.videoApprovedOn);
}
