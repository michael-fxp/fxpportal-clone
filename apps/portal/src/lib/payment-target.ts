/**
 * Where the payment screen's forms post and where its links go. Plain values, so server pages and client forms share them. A guardian (issue #605) uses the player's own screen and
 * routes for the child they act for, so there is one target.
 */
export type PaymentTarget = {
  /** Where the proof upload posts. */ proofUrl: string;
  /** The wizard's back tile on its first step. */ homeHref: string;
  /** Where the wizard goes after a proof is sent. */ doneHref: string;
};
/** The player's step 1 (the payment) on Home. Emails, WhatsApp and notifications link here. */
export const PAY_HREF = "/player/home?step=onboarding";
/** Issue #758: the same step, scrolled to the second payment's card. */
export const SECOND_PAY_HREF = `${PAY_HREF}#second-payment`;
export const PLAYER_PAYMENT_TARGET: PaymentTarget = { proofUrl: "/api/player/payment/proof", homeHref: "/player/home", doneHref: PAY_HREF };
/** "Need a different date?" help on the date picker (`/api/player/payment/due-date`). */
export const DUE_HELP = "Choose the closest date you can for now. Once we confirm your first payment, you can ask us for a different date from your payment screen.";
