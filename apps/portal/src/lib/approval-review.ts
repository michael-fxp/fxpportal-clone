import type { PlanReview } from "@/server/payment-flow";

/**
 * Issue #656: the model behind the scannable Approvals review page (/approvals/<id>). Pure: no React, no clock. The page keeps the forms that are rarely used closed and shows the one
 * next action in the summary. This file names the shapes that carry it: where a button leads (`ReviewTarget`, from the `TARGETS` table), which forms can be opened (`FormId`) and
 * what the next action is (`NextStep`, picked by the ordered rule tables).
 */

/** The forms that stay closed until needed. */
export type FormId = "plan-change" | "adjust-due" | "expiry" | "card-link" | "invite-parent";
/** Where a "go to" button leads: the element to scroll to and the form to open there, if any. */
export type ReviewTarget = { anchor: string; open?: FormId };

/** The anchors of the cards a next action points at. One table, so the page and the rules cannot disagree on an id. */
export const TARGETS = {
  split: { anchor: "review-split" },
  needsAction: { anchor: "review-needs-action" },
  ghl: { anchor: "review-ghl" },
  card: { anchor: "review-card" },
  proofs: { anchor: "review-proofs" },
  funds: { anchor: "review-funds" },
  second: { anchor: "review-second" },
  planChange: { anchor: "review-adjust", open: "plan-change" },
  expiry: { anchor: "review-adjust", open: "expiry" },
  adjustDue: { anchor: "review-adjust", open: "adjust-due" },
} as const satisfies Record<string, ReviewTarget>;

/** `act`: someone on the team has to do something. `wait`: the player has to. `done`: nothing is left. The tone is never the only signal: the title says it in words. */
export type NextStep = { tone: "act" | "wait" | "done"; title: string; action?: { label: string; target: ReviewTarget } };

/** What the viewer can do on this page that the review itself does not say. */
export type StepContext = { changePlan: boolean };
type Rule = (review: PlanReview, context: StepContext) => NextStep | null;

const pending = (review: PlanReview) => review.payments.filter(payment => payment.uploadedAt && !payment.rejectedAt && !payment.recordedAt);
const act = (title: string, label: string, target: ReviewTarget): NextStep => ({ tone: "act", title, action: { label, target } });

/** Funds reviewers only: what waits for them. In this order the first that holds is the one next action. */
const REVIEWER_RULES: readonly Rule[] = [
  review => review.split?.custom && !review.split.approvedAt && !review.split.declinedAt ? act("A split plan waits for a decision.", "Decide on the split", TARGETS.split) : null,
  review => review.activationFailedAt || review.welcomeFailedAt ? act("An email did not send.", "Retry the email", TARGETS.needsAction) : null,
  review => review.ghlFailed.length > 0 ? act("A GHL update did not go through.", "Fix the GHL update", TARGETS.ghl) : null,
  review => review.status === "card_requested" ? act("The player asked to pay by card.", "Answer the card request", TARGETS.card) : null,
  review => pending(review).some(payment => !payment.checkedAt) ? act("A proof of payment waits to be checked.", "Check the proof", TARGETS.proofs) : null,
  review => pending(review).length > 0 ? act("A proof is checked. Record the amount that arrived.", "Record the payment", TARGETS.proofs) : null,
  review => review.canFundsReceived ? act(review.acceptAsPaid ? "The payment is within the tolerance." : "The payment is recorded.", review.acceptAsPaid ? "Accept as paid in full" : "Tick Funds received", TARGETS.funds) : null,
  review => review.status === "card_link_sent" && pending(review).length === 0 ? { tone: "wait", title: "Waiting for the player to pay by card." } : null,
  review => review.dueDateRequest?.status === "open" && review.canActDueDate ? act("The player asked for a new due date.", "Decide on the date", TARGETS.second) : null,
  review => review.second && !review.second.recorded ? act("The second payment is not recorded yet.", "Record the second payment", TARGETS.second) : null,
];

/** Everyone: where the plan stands when nobody on the team has to act. */
const STATUS_RULES: readonly Rule[] = [
  (review, context) => review.status === "awaiting_payment"
    ? { tone: "wait", title: "Waiting for the player to pay.", ...(context.changePlan ? { action: { label: "Change plan", target: TARGETS.planChange } } : review.canSetExpiry ? { action: { label: "Set a new expiry date", target: TARGETS.expiry } } : {}) }
    : null,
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
