import { zonedInstant } from "./letter-fields";
import { OFFER_END_TIME, dateIn } from "./registration";
import { PAYMENT_ONLY } from "./payment-plan";
import type { R3Settings } from "./r3-settings";

/**
 * Issue #595 (R3.1 spec 4.4): how long an emailed link works. One rule for every link (invites, set-password, parent, partner and the payer's payment link), so the email and the
 * database never disagree.
 * - A place held date: the link works until that date at 23:59 in the player's zone, and never less than `link_min_hours` from when the email is sent.
 * - No place held date (for example a parent invite after payment, or any link sent after the deadline): `link_no_held_date_days` from when it is sent.
 *   A held date counts only while the plan still waits for payment and its end is after the send time (`liveHeldDate`); `offer_expires_on` is never empty, so without that test every new-flow
 *   account would have a held date, a past one included.
 * The payment page link also stops working once a receipt is uploaded; that is the upload's rule (server/payment-links.ts), not a time.
 */

/** The business zone a date-only (old) plan's held date is read in, as the rest of the portal reads it (`BUSINESS_TIME_ZONE`). */
export const DEFAULT_BUSINESS_ZONE = "Asia/Manila";
/** The day a place is held until: the local date (YYYY-MM-DD) in the player's zone. */
export type HeldDate = { date: string; zone: string };

/**
 * The held date of a plan: a timed offer's deadline day in its own zone (read a minute before the deadline, so a deadline at the start of a day names the day that ended, as the
 * emails do); an old date-only plan's `offer_expires_on` in the business zone.
 */
export function heldDateOf(plan: { offer_expires_on: string; offer_deadline_at?: string | null; offer_zone?: string | null }, businessZone = DEFAULT_BUSINESS_ZONE): HeldDate {
  const deadline = plan.offer_deadline_at ? Date.parse(plan.offer_deadline_at) : NaN;
  return plan.offer_zone && Number.isFinite(deadline) ? { date: dateIn(plan.offer_zone, deadline - 60_000), zone: plan.offer_zone } : { date: plan.offer_expires_on, zone: businessZone };
}

/** A plan row as the link rules read it: its offer deadline and the submission's status. */
export type LinkPlan = { offer_expires_on: string; offer_deadline_at?: string | null; offer_zone?: string | null; status: string };

/** The plan's held date for a link sent at `sentAtMs`: only while the plan waits for payment and the held end (23:59 in the player's zone) is still ahead; otherwise null (the no held date rule). */
export function liveHeldDate(plan: LinkPlan, sentAtMs: number, businessZone = DEFAULT_BUSINESS_ZONE): HeldDate | null {
  if (!(PAYMENT_ONLY as readonly string[]).includes(plan.status)) return null;
  const held = heldDateOf(plan, businessZone);
  return heldEndMs(held) > sentAtMs ? held : null;
}

/** The instant the held date ends: 23:59 that day in the player's zone (the end of that UTC day in the one case a zone has no 23:59). */
export function heldEndMs(held: HeldDate): number {
  const found = zonedInstant(held.date, OFFER_END_TIME, held.zone);
  return found.ok ? found.ms : Date.parse(`${held.date}T${OFFER_END_TIME}:59Z`);
}

/** When a link sent at `sentAtMs` stops working (ms). */
export function linkExpiryMs(input: { sentAtMs: number; held: HeldDate | null; settings: Pick<R3Settings, "link_min_hours" | "link_no_held_date_days"> }): number {
  const { sentAtMs, held, settings } = input;
  return held ? Math.max(heldEndMs(held), sentAtMs + settings.link_min_hours * 3_600_000) : sentAtMs + settings.link_no_held_date_days * 86_400_000;
}
