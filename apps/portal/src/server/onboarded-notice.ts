import { formatMinor, parseMinor } from "@/lib/payments";
import { approvalStatusLabel } from "@/lib/player-approvals";
import { PRICE_BOOK_CURRENCY } from "@/lib/price-book";
import type { OnboardingAnswers } from "@/lib/onboarding";
import type { Setup } from "@/lib/payment-plan";
import type { ApprovalStatus } from "@/lib/player-approvals";

/**
 * Issue #689: the bell notice every other active admin gets when a player is onboarded (`POST /api/onboarding`, a new registration only; a correction sends none). In-app only:
 * the Player Approvers' receipt email (approval-notice.ts) is unchanged. One row per admin in `notifications`, written after the save, best effort like `notifyVideoMove`:
 * a failure is logged by event name only and never reaches the submission.
 */
export const ONBOARDED_KIND = "player_onboarded";

/** How the notice words the first payment. */
const PAYMENT_TYPE = { paid_in_full: "Paid in full", full: "Full payment", deposit: "Deposit" } as const;
export type OnboardedPayment = { type: keyof typeof PAYMENT_TYPE; minor: number; currency: string };

type PaymentAnswers = Pick<OnboardingAnswers, "paymentPlan" | "totalPrice" | "amountPaid" | "currency">;

/**
 * The payment the registration starts with, or null when the form gave no amount.
 * - New flow (`setup`): the first payment of the chosen option, in the Price Book currency. Full is the whole price; Split and Custom start with their first instalment, a deposit.
 * - Old flow: the answers. A registration saved as Pending Approval is the paid-in-full one (onboarding.ts `paidInFull`); an amount below the price is a deposit; a Full plan with
 *   nothing paid yet is the whole price.
 */
export function onboardedPayment(answers: PaymentAnswers, status: ApprovalStatus, setup?: Pick<Setup, "paymentOption" | "price" | "split">): OnboardedPayment | null {
  if (setup) {
    if (setup.paymentOption === "full") return { type: "full", minor: setup.price.btMinor, currency: PRICE_BOOK_CURRENCY };
    return setup.split ? { type: "deposit", minor: setup.split.firstMinor, currency: PRICE_BOOK_CURRENCY } : null;
  }
  const price = parseMinor(answers.totalPrice), paid = parseMinor(answers.amountPaid), { currency } = answers;
  if (status === "pending_review" && price) return { type: "paid_in_full", minor: price, currency };
  if (paid) return { type: "deposit", minor: paid, currency };
  return answers.paymentPlan === "full" && price ? { type: "full", minor: price, currency } : null;
}

export type OnboardedInput = {
  submissionId: string; playerName: string;
  /** Left out of the recipients, and named in the title (`submitter.name`: the account's name, else its email). */
  submitter: { id: string; name: string };
  /** The status the registration was saved with. */
  status: ApprovalStatus; payment: OnboardedPayment | null; at: string;
};
export type OnboardedNotice = { kind: typeof ONBOARDED_KIND; title: string; body: string; href: string };

/** "€500", "€1,200.50": the portal's money text, without the ".00" of a whole amount (the issue's examples). */
const amountText = (payment: OnboardedPayment) => formatMinor(payment.minor, payment.currency).replace(/\.00$/, "");

/** `<Player name> onboarded by <submitter name>`; `Deposit €500 · awaiting payment` (the state alone when no amount is known); the registration's review page. */
export function onboardedNotice({ submissionId, playerName, submitter, status, payment }: Pick<OnboardedInput, "submissionId" | "playerName" | "submitter" | "status" | "payment">): OnboardedNotice {
  const state = approvalStatusLabel(status);
  return {
    kind: ONBOARDED_KIND, title: `${playerName} onboarded by ${submitter.name}`, href: `/approvals/${submissionId}`,
    body: payment ? `${PAYMENT_TYPE[payment.type]} ${amountText(payment)} · ${state.toLowerCase()}` : state,
  };
}

/** One `INSERT ... SELECT` for every active admin except the submitter. */
export function onboardedNoticeStatement(database: D1Database, input: OnboardedInput): D1PreparedStatement {
  const { kind, title, body, href } = onboardedNotice(input);
  return database.prepare(`INSERT INTO notifications (id, account_id, kind, title, body, href, created_at)
    SELECT lower(hex(randomblob(16))), a.id, ?1, ?2, ?3, ?4, ?5 FROM account a WHERE a.role = 'admin' AND a.status = 'active' AND a.id <> ?6`)
    .bind(kind, title, body, href, input.at, input.submitter.id);
}

/** Best effort, after the registration has been saved: a failure here is logged by name and never reaches the caller. */
export async function notifyOnboarded(database: D1Database, input: OnboardedInput): Promise<void> {
  try { await onboardedNoticeStatement(database, input).run(); }
  catch { console.error(JSON.stringify({ event: "onboarded_notification_failed" })); }
}
