import { playerDate } from "@/lib/dates";
import { euro, todayIn } from "@/lib/payment-plan";
import { can } from "@/lib/permissions";
import { actorIdOf, actsAsGuardian } from "@/lib/portal-context";
import { holdOf } from "./airwallex-deposits";
import type { ShortlistCardData } from "@/lib/shortlist-form";
import type { LockReason } from "./opportunity-requests";
import { instalmentTitle, nextAmountSql, payEarlyChosenAt, playerPlan, recordedSql, scheduleOf, secondPayment, secondZone } from "./payment-flow";
import type { BusinessClock, FlowDeps, PlayerSession, SecondPayment } from "./payment-flow";
import { depositWaitingSql } from "./payment-flow-jobs";
import { secondNow } from "./second-payment";
import { requireSameOrigin } from "./security";

/**
 * Issue #762: "Pay the rest now" on Home, for a split or Custom plan with money left. `readPayRest` is what the getting-ready and live Homes show; `choosePayEarly` is the only
 * writer of the mark that the player chose to pay early (opening a page never sets it).
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
export const NOTHING_TO_PAY = "There is nothing to pay right now.";
export const PAYMENT_BEING_CHECKED = "We are checking your payment.";
export const PAYMENT_CHANGED = "Your payment changed. Reload the page and try again.";
const FAILED = "That did not work. Try again.";

/** The card on Home: a line, the button's words (null while money that has arrived waits to be checked) and its weight: secondary while paying is optional. */
export type PayRest = { line: string; button: string | null; variant: "primary" | "secondary" };

const leftOf = (second: SecondPayment) => Math.max(second.amountMinor - second.recordedMinor, 0);

/**
 * The instalment this player can pay now, or the words that say why not: nothing is left (or there is no payment page), or money that has arrived is still being checked: a proof,
 * or an Airwallex deposit as the jobs read it (`depositWaitingSql`). Home and the button read this one rule.
 */
async function payableNow(database: D1Database, accountId: string) {
  const plan = await playerPlan(database, accountId), second = plan && await secondPayment(database, plan);
  if (!plan || !second || second.recordedAt) return NOTHING_TO_PAY;
  if (second.uploadedAt || !await database.prepare(`SELECT 1 FROM onboarding_submissions s WHERE s.id = ? AND ${depositWaitingSql("s")}`).bind(plan.submission_id).first()) return PAYMENT_BEING_CHECKED;
  return second.canUpload ? { plan, second } : NOTHING_TO_PAY;
}

/** What Home offers this player, or null: nothing left, or no payment page (an old plan). Never throws, so the card fails alone. */
export async function readPayRest(database: D1Database, accountId: string, clock: BusinessClock): Promise<PayRest | null> {
  try {
    const found = await payableNow(database, accountId);
    if (found === PAYMENT_BEING_CHECKED) return { line: found, button: null, variant: "secondary" };
    if (typeof found === "string") return null;
    const { plan, second } = found;
    // The one switch: is this payment asked for? A Custom instalment has an agreed date, so from the day it is due (`holdOf`'s line, 7 days before). A plain Split by issue #758's
    // rule (the approved video, or the date). Until then paying is optional, with no date and a secondary button.
    const requested = scheduleOf(plan) ? holdOf(plan, second.seq, clock.zone, clock.nowMs) !== "not_due" : (await secondNow(database, plan, second, clock)).asked;
    const when = !requested || !second.dueOn ? "You can pay it whenever you like."
      : `It ${second.dueOn < todayIn(secondZone(plan, plan.offer_zone ?? clock.zone), clock.nowMs) ? "was" : "is"} due on ${playerDate(second.dueOn)}.`;
    const left = euro(leftOf(second)), variant = requested ? "primary" : "secondary";
    // A Custom plan with more instalments to come: only the next one can be paid today.
    if (second.seq < second.of) {
      const title = instalmentTitle(second);
      return { line: `${title} is ${left}. ${when}`, button: `Pay ${title.toLowerCase()} now`, variant };
    }
    return { line: `You have ${left} left on your plan. ${when}`, button: "Pay the rest now", variant };
  } catch { log("pay_rest_read_failed"); return null; }
}

/**
 * One button per payment on Home (issues #762 and #769). An overdue payment that is the one thing today has its own "Pay now", so neither card repeats it. Once the Shortlist form is
 * submitted, its balance card names the same payment and replaces the pay card: the video is approved by then, so the payment is asked for and no choice to pay early is needed.
 */
export function onePayButton(pay: PayRest | null, shortlist: ShortlistCardData | null, oneThing?: LockReason): { payRest: PayRest | null; shortlist: ShortlistCardData | null } {
  const payNow = oneThing === "payment_overdue" || oneThing === "program_paused", payRest = payNow && pay?.button ? null : pay, balance = shortlist?.balance;
  return { payRest: balance && (balance.kind === "second" || balance.checking) ? null : payRest, shortlist: payNow && shortlist ? { ...shortlist, noPay: true } : shortlist };
}

/**
 * POST /api/player/payment/pay-early. For a payment that is not early any more there is nothing to record. Else the mark and its event go in one batch, only while the instalment,
 * its amount and its recorded total are still the ones read and no money is waiting. Pressing again changes nothing; a mark for an earlier instalment or another amount is replaced.
 */
export async function choosePayEarly(request: Request, deps: FlowDeps, user: PlayerSession | null): Promise<Response> {
  try {
    try { requireSameOrigin(request); } catch { return json({ error: "Forbidden." }, 403); }
    if (!user || user.status !== "active" || !can(user, "player.self")) return json({ error: "Sign in required." }, 401);
    const database = deps.database, nowMs = (deps.now ?? Date.now)(), found = await payableNow(database, user.id);
    if (typeof found === "string") return json({ error: found }, 409);
    const { plan, second } = found;
    // Not early: the payment step shows by the date and a deposit follows today's rules, so there is no choice to record or to tell staff.
    if (holdOf(plan, second.seq, deps.zone, nowMs) !== "not_due") return json({ ok: true });
    const id = plan.submission_id, { seq, amountMinor } = second, actor = actorIdOf(user), eventId = crypto.randomUUID(), at = new Date(nowMs).toISOString();
    const title = instalmentTitle(second);
    const results = await database.batch([
      database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'chose_to_pay_early',?,? FROM payment_plans p
        WHERE p.submission_id = ? AND p.next_seq = ? AND ${nextAmountSql("p")} = ?
        AND EXISTS (SELECT 1 FROM onboarding_submissions s WHERE s.id = p.submission_id AND s.status = 'funds_received' AND s.flow_version = 2 AND ${depositWaitingSql("s")})
        AND NOT EXISTS (SELECT 1 FROM plan_payments WHERE submission_id = p.submission_id AND seq = p.next_seq AND rejected_at IS NULL AND recorded_at IS NULL)
        AND ${recordedSql("p.next_seq")} = ?
        AND NOT EXISTS (SELECT 1 FROM payment_plan_extras WHERE submission_id = p.submission_id AND pay_early_seq = p.next_seq AND pay_early_due_minor = ${nextAmountSql("p")})`)
        .bind(eventId, id, at, actor, JSON.stringify({ summary: `Chose to pay ${euro(leftOf(second))} (${title.toLowerCase()}) early.`, seq, due: euro(amountMinor), ...(actsAsGuardian(user) ? { by: "parent" } : {}) }),
          id, seq, amountMinor, id, second.bookedMinor),
      database.prepare(`INSERT INTO payment_plan_extras(submission_id, pay_early_seq, pay_early_due_minor, pay_early_at, pay_early_by) SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM plan_events WHERE id = ?)
        ON CONFLICT(submission_id) DO UPDATE SET pay_early_seq = excluded.pay_early_seq, pay_early_due_minor = excluded.pay_early_due_minor, pay_early_at = excluded.pay_early_at, pay_early_by = excluded.pay_early_by`)
        .bind(id, seq, amountMinor, at, actor, eventId),
    ]);
    if (results[0].meta.changes === 1) return json({ ok: true });
    // Nothing written: the mark is there already (a second press), or something happened since the read. Read again and answer for what is there now.
    const again = await payableNow(database, user.id);
    if (typeof again === "string") return json({ error: again }, 409);
    return again.second.seq === seq && await payEarlyChosenAt(database, again.plan) ? json({ ok: true }) : json({ error: PAYMENT_CHANGED }, 409);
  } catch { log("pay_early_failed"); return json({ error: FAILED }, 500); }
}
