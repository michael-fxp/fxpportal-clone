import { todayIn } from "@/lib/payment-plan";
import { daysToOnboard, onboardCountdownText, onboardingOverdue } from "@/lib/onboard-by";

/**
 * Issue #276: the player's onboard-by state from D1, for the countdown on Home, the request lock and the staff screens. One newest new-flow registration per account.
 * Paid: Funds received (the first funds are in). Complete: the profile went live (`profile_live_at`, stored the first time the Window ready score reaches 100). The lock is
 * computed from these and today's date in the offer's zone, so it lifts by itself.
 */
export type OnboardState = {
  submissionId: string; onboardBy: string | null; today: string; days: number | null; paid: boolean; complete: boolean; overdue: boolean;
};
type Row = { id: string; status: string; offer_expires_on: string | null; offer_zone: string | null; profile_live_at: string | null };
const SQL = `SELECT s.id, s.status, p.offer_expires_on, p.offer_zone, x.profile_live_at FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id
  LEFT JOIN payment_plan_extras x ON x.submission_id = s.id`;

export const onboardStateOf = (row: Row, zone: string, nowMs: number): OnboardState => {
  const today = todayIn(row.offer_zone || zone, nowMs), paid = row.status === "funds_received", complete = !!row.profile_live_at;
  return { submissionId: row.id, onboardBy: row.offer_expires_on, today, days: daysToOnboard(row.offer_expires_on, today), paid, complete, overdue: onboardingOverdue({ paid, complete, onboardBy: row.offer_expires_on, today }) };
};

/** The account's state (newest new-flow registration), or null without one. */
export async function onboardState(database: D1Database, accountId: string, zone: string, nowMs: number): Promise<OnboardState | null> {
  const row = await database.prepare(`${SQL} WHERE s.player_account_id = ? AND s.flow_version = 2 ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1`).bind(accountId).first<Row>();
  return row ? onboardStateOf(row, zone, nowMs) : null;
}

/** One registration's state (the staff review), or null when it is not a new-flow plan. */
export async function onboardStateForSubmission(database: D1Database, submissionId: string, zone: string, nowMs: number): Promise<OnboardState | null> {
  const row = await database.prepare(`${SQL} WHERE s.id = ? AND s.flow_version = 2`).bind(submissionId).first<Row>();
  return row ? onboardStateOf(row, zone, nowMs) : null;
}

/** Home's countdown: shown to a paid player who is not complete, with a readable date. */
export type OnboardCountdown = { text: string; overdue: boolean };
export function onboardCountdown(state: OnboardState | null): OnboardCountdown | null {
  if (!state || !state.paid || state.complete || state.days === null) return null;
  return { text: onboardCountdownText(state.days), overdue: state.overdue };
}
