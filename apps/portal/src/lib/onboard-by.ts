import type { Mail } from "./approval-notice";
import { bodyLine, emailButton, emailLogoUrl, emailParagraph, renderEmail } from "./email-layout";
import { playerDate } from "./dates";

/**
 * Issue #276 (owner decision 25 Nov 2026: soft lock plus a staff alert), pure. The onboard-by date is the offer's `offer_expires_on` (the date on the letter and `onboardByText`).
 * The countdown is in calendar days in the business zone. A paid player (Funds received) who is not live by the end of that date is "onboarding overdue": opportunity requests
 * lock until onboarding is complete, staff get one alert, and the lock lifts by itself. Nothing about the payment or the plan changes. Unpaid offers keep #185.
 */
const DAY_MS = 86_400_000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Calendar days from `today` to the onboard-by date (both YYYY-MM-DD): 0 on the day, negative once it has passed. Null when either cannot be read. */
export function daysToOnboard(onboardBy: string | null | undefined, today: string): number | null {
  if (!onboardBy || !ISO_DAY.test(onboardBy) || !ISO_DAY.test(today)) return null;
  const days = Math.round((Date.parse(`${onboardBy}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS);
  return Number.isNaN(days) ? null : days;
}

export const ONBOARDING_OVERDUE = "Onboarding overdue";
/** "5 days left to onboard", "1 day left to onboard", "Last day to onboard" on the day, then "Onboarding overdue". */
export function onboardCountdownText(days: number): string {
  if (days < 0) return ONBOARDING_OVERDUE;
  if (days === 0) return "Last day to onboard";
  return `${days} ${days === 1 ? "day" : "days"} left to onboard`;
}

/**
 * The reminder due on a day (7 days before, 2 days before, on the day). One window each, as the second-payment reminders: a run that missed the exact day still sends the reminder
 * that is current, and never an older one. 7d covers 7 to 3 days left, 2d covers 2 and 1, day covers 0. Null outside them.
 */
export type OnboardReminderKind = "7d" | "2d" | "day";
export function onboardReminderKind(days: number | null): OnboardReminderKind | null {
  if (days === null || days < 0 || days > 7) return null;
  return days >= 3 ? "7d" : days >= 1 ? "2d" : "day";
}

/** The onboarding lock: a paid player, not complete, after the onboard-by date. Computed, never stored, so it lifts as soon as onboarding is complete (or the date moves). */
export function onboardingOverdue(input: { paid: boolean; complete: boolean; onboardBy: string | null | undefined; today: string }): boolean {
  const days = daysToOnboard(input.onboardBy, input.today);
  return input.paid && !input.complete && days !== null && days < 0;
}

/* Words shared by the API, the player pages and the staff screens (client safe). */
export const ONBOARDING_LOCK_MESSAGE = "Finish onboarding to request opportunities.";
export const ONBOARDING_HREF = "/player/home";
export const ONBOARDING_ACTION = "Finish onboarding";
/** The player's line on Home once the date has passed. */
export const ONBOARDING_PAUSED_LINE = "Opportunities and requests are paused until you finish onboarding. Reach 100 and they open again.";
/** The staff line on /approvals/<id> and the player record. */
export const STAFF_ONBOARDING_LOCK_LINE = "Requests locked: onboarding overdue";
export const STAFF_ONBOARDING_BODY = "The onboard-by date has passed and the player is not at 100. Opportunity requests are paused until onboarding is complete; follow up with the player.";

/** The player's in-app notice for a reminder. */
export function onboardReminderTitle(days: number): string {
  return days === 0 ? "Last day to finish onboarding" : `${days} ${days === 1 ? "day" : "days"} left to finish onboarding`;
}
/**
 * Issue #602 (R3.1 spec 6.5, 4.7): the reminder's body, the deadline as DD/MM/YYYY. `notFullyPaid` (issue #598): a plan not fully paid gets the spec's split line, which says outreach
 * starts after full payment.
 */
export function onboardReminderBody(onboardBy: string, notFullyPaid = false): string {
  const by = ISO_DAY.test(onboardBy) ? ` by ${playerDate(onboardBy)}` : "";
  if (notFullyPaid) return `Finish your details, CV and highlight footage${by} so your profile is ready. We start presenting you to clubs once your program is fully paid.`;
  return `Finish your details, CV and highlight footage${by} so we can start presenting you to clubs this window.`;
}

/** The player's reminder email (spec 6.5, the main layout). Never a payment detail. The headline counts the days; the body adds where the score is. */
export function onboardReminderMail(input: { to: string; playerName: string; days: number; onboardBy: string; baseUrl: string; notFullyPaid?: boolean }): Mail {
  const subject = input.days === 0 ? "Today is your last day to onboard" : `${input.days} ${input.days === 1 ? "day" : "days"} left to finish onboarding`;
  const name = bodyLine(input.playerName).split(" ")[0] ?? "";
  const left = input.days === 0 ? "today is your last day to finish onboarding" : `${input.days} ${input.days === 1 ? "day" : "days"} left to finish onboarding`;
  const headline = name ? `${name}, ${left}.` : `${left.charAt(0).toUpperCase()}${left.slice(1)}.`;
  const link = new URL(ONBOARDING_HREF, input.baseUrl).href;
  return { to: input.to, subject, ...renderEmail({ preheader: subject, logoUrl: emailLogoUrl(link), label: "Onboarding", headline,
    blocks: [emailParagraph(`${onboardReminderBody(input.onboardBy, input.notFullyPaid)} Your Window Ready score on Home shows what's left.`), emailButton(link, "Open your portal")] }) };
}

/** The staff alert (in-app only) when a paid player misses the onboard-by date. */
export const onboardLockAlertTitle = (name: string) => `Onboarding overdue: ${name}`;
