import { secondDueOn, todayIn } from "@/lib/payment-plan";
import { secondPaymentNow } from "@/lib/second-payment";
import { dueInput, playerPlan, playerZone, scheduleOf, secondPayment, secondZone } from "./payment-flow";
import type { BusinessClock, PlanRow, SecondPayment } from "./payment-flow";

/**
 * Issue #758: the stored facts of `secondPaymentNow` for one plan with a payment now payable (`secondPayment`), judged on the day it is on its clock (`secondZone`; `clock.zone` for a Custom plan).
 * The reminders already sent are read off the job's own keys, so a second run of the job reads what the first one sent.
 */
export async function secondNow(database: D1Database, plan: PlanRow, second: SecondPayment, clock: BusinessClock) {
  const zone = secondZone(plan, clock.zone), today = todayIn(zone, clock.nowMs), due = dueInput(plan);
  const facts = await database.prepare(`SELECT
      EXISTS (SELECT 1 FROM player_videos v WHERE v.ghl_contact_id = s.ghl_contact_id AND (v.status = 'done' OR v.is_update = 1)) AS video_done,
      EXISTS (SELECT 1 FROM checkin_holds h WHERE h.account_id = s.player_account_id AND h.ended_at IS NULL AND h.starts_on <= ?2 AND h.ends_on >= ?2)
        OR EXISTS (SELECT 1 FROM player_pause p WHERE p.contact_id = s.ghl_contact_id AND p.resumed_at IS NULL)
        OR EXISTS (SELECT 1 FROM player_contacts c WHERE c.contact_id = s.ghl_contact_id AND c.status = 'paused') AS held
    FROM onboarding_submissions s WHERE s.id = ?1`).bind(plan.submission_id, today).first<{ video_done: number; held: number }>();
  // The keys: `reminder:second_7d:<id>:<due>`, `reminder:second_1d:<id>:<due>` and `reminder:second_3d:<id>:<due>:<day>`; their WhatsApp copies end `:wa`.
  const [week, day, series] = ["7d", "1d", "3d"].map(kind => `reminder:second_${kind}:${plan.submission_id}:`);
  const sent = await database.prepare(`SELECT MIN(CASE WHEN instr(key, ?4) = 1 THEN substr(key, -10) END) AS first, MAX(CASE WHEN instr(key, ?4) = 1 THEN substr(key, -10) END) AS last, MAX(sent_at) AS latest
    FROM scheduled_sends WHERE ((key >= ?1 AND key < ?1 || '~') OR (key >= ?2 AND key < ?2 || '~') OR (key >= ?3 AND key < ?3 || '~')) AND key NOT LIKE '%:wa'`)
    .bind(week, day, series, `${series}${secondDueOn(due) ?? "none"}:`).first<{ first: string | null; last: string | null; latest: string | null }>();
  return secondPaymentNow({
    due, plain: plan.payment_option === "split" && !scheduleOf(plan), paid: !!second.recordedAt, partPaid: !second.recordedAt && second.recordedMinor > 0,
    proof: second.uploadedAt ? "waiting" as const : second.rejection ? "rejected" as const : "none" as const,
    videoDone: facts?.video_done === 1, dateSet: !!plan.second_date_set_at, remindersOff: !!plan.second_reminders_off_at, held: facts?.held === 1, today,
    sent: { first: sent?.first ?? null, last: sent?.last ?? null, any: sent?.latest ? todayIn(zone, Date.parse(sent.latest)) : null },
  });
}

/** Issue #758: the player has a split's second payment to make now, so the screen after the approved video (and its YouTube link) is the payment step. */
export async function secondPaymentWaiting(database: D1Database, accountId: string, nowMs = Date.now()): Promise<boolean> {
  const plan = await playerPlan(database, accountId), second = plan && await secondPayment(database, plan);
  if (!plan || !second || second.recordedAt || second.uploadedAt || scheduleOf(plan)) return false;
  return !!(await secondNow(database, plan, second, { zone: playerZone(plan), nowMs })).dueOn;
}
