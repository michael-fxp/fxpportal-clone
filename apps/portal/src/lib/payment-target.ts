/**
 * Issue #502 (PR B): where the payment screen's forms post and where its links go. The player's by default; on /parent the same screen posts the proof to the parent's own route for
 * that child (the server checks the parent's link to the child and the plan again) and goes back to /parent. Plain values, so server pages and client forms share them.
 */
export type PaymentTarget = {
  /** Where the proof upload posts. */ proofUrl: string;
  /** The wizard's back tile on its first step. */ homeHref: string;
  /** Where the wizard goes after a proof is sent. */ doneHref: string;
  /** QA N3: the parent reads the screen, so help that only the player can act on is worded for the parent. */ parent?: true;
};
/** The player's step 1 (the payment) on Home. Emails, WhatsApp and notifications link here. */
export const PAY_HREF = "/player/home?step=onboarding";
export const PLAYER_PAYMENT_TARGET: PaymentTarget = { proofUrl: "/api/player/payment/proof", homeHref: "/player/home", doneHref: PAY_HREF };
export const parentProofPath = (childId: string) => `/api/parent/children/${encodeURIComponent(childId)}/payment/proof`;
export const parentPaymentTarget = (childId: string): PaymentTarget => ({ proofUrl: parentProofPath(childId), homeHref: "/parent", doneHref: "/parent", parent: true });
/** QA F1: where the parent's Terms of Service tick posts for one child (a payment matched before any proof). */
export const parentTermsPath = (childId: string) => `/api/parent/children/${encodeURIComponent(childId)}/terms`;
/** "Need a different date?" help on the date picker. Only the player can ask for a different date (`/api/player/payment/due-date`), so the parent's help says so (QA N3). */
export const DUE_HELP = "Choose the closest date you can for now. Once we confirm your first payment, you can ask us for a different date from your payment screen.";
export const PARENT_DUE_HELP = "Choose the closest date you can for now. Once we confirm the first payment, ask your child to request a different date from their payment screen, or contact us.";
