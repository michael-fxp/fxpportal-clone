import type { PriceFieldAnswers } from "@/components/payment-setup-section";
import type { StatusTone } from "@fxp/design-system";
import type { PlanReview } from "@/server/payment-flow";
import { packageKey } from "./payment-plan";

/**
 * Issue #656: the model behind the scannable Approvals review page (/approvals/<id>). Pure: no React, no clock. The page keeps the forms that are rarely used closed and shows the one
 * next action in the summary. This file names the shapes that carry it: where a button leads (`ReviewTarget`, from the `TARGETS` table), which forms can be opened (`FormId`) and
 * what the next action is (`NextStep`, picked by the ordered rule tables).
 */

/** The forms that stay closed until needed. */
export type FormId = "plan-change" | "adjust-due" | "expiry" | "card-link" | "invite-parent";
/**
 * Each form's row on the page: the element id of its `Disclosure` (so a button can find the form it opened and a test can find the row) and whether it opens in a dialog, which moves focus into
 * itself. One table, so the page and the "go to" buttons cannot disagree on an id.
 */
export const FORMS = {
  "plan-change": { row: "review-form-plan-change", dialog: true },
  "adjust-due": { row: "review-form-adjust-due", dialog: false },
  expiry: { row: "review-form-expiry", dialog: false },
  "card-link": { row: "review-form-card-link", dialog: false },
  "invite-parent": { row: "review-form-invite-parent", dialog: false },
} as const satisfies Record<FormId, { row: string; dialog: boolean }>;
/** The status pill of each plan status. */
export const STATUS_TONE: Record<string, StatusTone> = { awaiting_payment: "neutral", proof_uploaded: "warning", card_requested: "info", card_link_sent: "info", funds_received: "success", rejected: "neutral" };
/** Where an action's result shows: under the button group that caused it. */
export type Spot = "adjustDue" | "planChange" | "welcomePack" | "goalsReview" | "activation" | "welcome" | "expiry" | "second" | "split" | "card" | "cardLink" | "proof" | "record" | "funds" | "login" | "invite" | "planApproval" | "invoice" | "dueDate" | "secondDate" | "reminders" | "ghl";
/** The result of an action, as the page keeps it until the next one: its tone, its words, the button group it shows under (`at`) and, for a list row, the row. */
export type ReviewMessage = { tone: "success" | "warning" | "error"; text: string; at: Spot; row?: string };

/** Where a "go to" button leads: the element to scroll to and the form to open there, if any. */
export type ReviewTarget = { anchor: string; open?: FormId };

/** Where focus lands when the row that caused a result is gone (its form unmounts on success). */
export const LANDINGS = { logins: "review-logins", cardLink: "review-card-link" } as const;

/** The anchors of the cards a next action points at. One table, so the page and the rules cannot disagree on an id. */
export const TARGETS = {
  split: { anchor: "review-split" },
  needsAction: { anchor: "review-needs-action" },
  ghl: { anchor: "review-ghl" },
  card: { anchor: "review-card" },
  proofs: { anchor: "review-proofs" },
  funds: { anchor: "review-funds" },
  second: { anchor: "review-second" },
  planApproval: { anchor: "review-plan-approval" },
  planChange: { anchor: "review-adjust", open: "plan-change" },
  expiry: { anchor: "review-adjust", open: "expiry" },
  adjustDue: { anchor: "review-adjust", open: "adjust-due" },
} as const satisfies Record<string, ReviewTarget>;

/** `act`: someone on the team has to do something. `wait`: the player has to. `done`: nothing is left. The tone is never the only signal: the title says it in words. */
export type NextStep = { tone: "act" | "wait" | "done"; title: string; action?: { label: string; target: ReviewTarget } };

/** What the page knows that the review itself does not carry: a plan change waits for the funds approver (the page loads that approval next to the review). */
export type StepContext = { planChangeWaiting: boolean };
type Rule = (review: PlanReview, context: StepContext) => NextStep | null;

/** A custom split (or custom price) that nobody has approved or declined yet. */
export const splitWaits = (review: Pick<PlanReview, "split">) => !!review.split?.custom && !review.split.approvedAt && !review.split.declinedAt;
const pending = (review: PlanReview) => review.payments.filter(payment => payment.uploadedAt && !payment.rejectedAt && !payment.recordedAt);
const act = (title: string, label: string, target: ReviewTarget): NextStep => ({ tone: "act", title, action: { label, target } });

/** Funds reviewers only: what waits for them. In this order the first that holds is the one next action. */
const REVIEWER_RULES: readonly Rule[] = [
  // Issue #690: a funds approver (or anyone, on a plain split) approves; a funds reviewer on a Custom plan can only read it and decline it.
  review => splitWaits(review) ? act((review.split!.schedule.length === 0 || review.approver) ? "Approve split" : "A split plan waits for the funds approver.", "Review", TARGETS.split) : null,
  // Issue #656 (review of #666): the funds approver's own decision, on the page, not inside the Change plan dialog.
  (review, context) => review.approver && context.planChangeWaiting ? act("A plan change waits for your decision.", "Decide on the plan change", TARGETS.planApproval) : null,
  review => review.activationFailedAt || review.welcomeFailedAt ? act("An email did not send.", "Retry the email", TARGETS.needsAction) : null,
  review => review.ghlFailed.length > 0 ? act("A GHL update did not go through.", "Fix the GHL update", TARGETS.ghl) : null,
  review => review.status === "card_requested" ? act("The player asked to pay by card.", "Answer the card request", TARGETS.card) : null,
  // Issue #690: the separate Proof checked button is gone, so one rule covers a proof that waits (Funds Received stamps it as checked). The first payment is recorded in the Proof & Funds Received card;
  // a later payment is recorded in its own card.
  review => { const waiting = pending(review)[0]; return waiting ? act(waiting.seq >= 2 ? "Verify proof & record the payment" : "Verify proof & confirm deposit", "Review", waiting.seq >= 2 ? TARGETS.second : TARGETS.proofs) : null; },
  review => review.canFundsReceived ? act(review.acceptAsPaid ? "The payment is within the tolerance." : "The payment is recorded.", review.acceptAsPaid ? "Accept as paid in full" : "Funds Received", TARGETS.funds) : null,
  review => review.status === "card_link_sent" && pending(review).length === 0 ? { tone: "wait", title: "Waiting for the player to pay by card." } : null,
  review => review.dueDateRequest?.status === "open" && review.canActDueDate ? act("The player asked for a new due date.", "Decide on the date", TARGETS.second) : null,
  review => review.second && !review.second.recorded ? act("The second payment is not recorded yet.", "Record the second payment", TARGETS.second) : null,
];

/** Everyone: where the plan stands when nobody on the team has to act. */
const STATUS_RULES: readonly Rule[] = [
  // An expired offer: the player cannot pay, so the team has to give a new date. The player's one reopen request makes it more urgent, and the title says so.
  review => review.status === "awaiting_payment" && review.offerExpired
    ? { tone: "act", title: review.reopenRequestedAt && !review.reopenedAt ? "The offer expired and the player asked to open it again." : "The offer expired. The player cannot pay.",
      ...(review.canSetExpiry ? { action: { label: "Set a new expiry date", target: TARGETS.expiry } } : {}) }
    : null,
  (review, context) => review.status === "awaiting_payment" && context.planChangeWaiting ? { tone: "wait", title: "A plan change waits for the funds approver.", action: { label: "See the request", target: TARGETS.planApproval } } : null,
  // No letter has gone while a split waits or a setup email failed, so the player is not the one being waited for. Funds reviewers meet both in the rules above; anyone else lands here.
  review => review.status === "awaiting_payment" && splitWaits(review) ? { tone: "wait", title: "A split plan waits for a funds reviewer.", action: { label: "See the split", target: TARGETS.split } } : null,
  review => review.status === "awaiting_payment" && (review.activationFailedAt || review.welcomeFailedAt) ? { tone: "wait", title: "A setup email did not send. A funds reviewer retries it." } : null,
  review => review.status === "awaiting_payment" ? { tone: "wait", title: "Waiting for the player to pay." } : null,
  review => review.status === "proof_uploaded" || review.status === "card_requested" ? { tone: "wait", title: "A funds reviewer handles the payment." } : null,
  review => review.status === "funds_received" && review.second && !review.second.recorded ? { tone: "wait", title: "Waiting for the second payment." } : null,
  review => review.status === "funds_received" ? { tone: "done", title: review.clubOutreachStartedAt ? "Paid in full. Nothing left to do here." : "Funds received. Nothing left to do here." } : null,
];

/** The one next action on a record. Funds reviewers see what waits for them first; every viewer then gets the plan's standing, so the answer is never empty. */
export function nextStep(review: PlanReview, context: StepContext): NextStep {
  const rules = review.reviewer ? [...REVIEWER_RULES, ...STATUS_RULES] : STATUS_RULES;
  for (const rule of rules) { const step = rule(review, context); if (step) return step; }
  return { tone: "wait", title: `${review.statusLabel}. Nothing to do yet.` };
}

/**
 * Change plan starts from the plan as it is: its price row, its payment option (a schedule is Custom) and, for Custom, its instalments. The server page uses it at load; the browser uses
 * it again after a decision on a waiting change, so the form never starts from a plan that has since changed.
 */
export function planStart(review: Pick<PlanReview, "package" | "priceRowId" | "paymentOption" | "split">): PriceFieldAnswers {
  const schedule = review.split?.schedule ?? [], custom = schedule.length > 0;
  return {
    package: packageKey(review.package), priceRowId: review.priceRowId ?? "", paymentOption: custom ? "custom" : review.paymentOption === "split" ? "split" : "full", customAmount: "", splitFirst: "", splitSecond: "",
    instalments: custom ? JSON.stringify(schedule.map(item => ({ amount: item.amount.replace(/[^0-9.]/g, ""), dueOn: item.dueOn }))) : "",
  };
}
