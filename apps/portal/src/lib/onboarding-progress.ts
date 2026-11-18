import type { ProgressStep } from "@fxp/design-system";
import type { PaymentLinkState } from "./payment-link";
import type { RegistrationStatus } from "./player-approvals";

/**
 * The whole onboarding flow as four steps, shown on the Onboard Player form, the Approvals detail page and the closer's player page:
 * the form is saved, the payment link goes out, the player uploads the receipt, the approver decides. An approved registration completes every step.
 */
export const ONBOARDING_STEPS: readonly ProgressStep[] = [
  { title: "Player details", description: "Contact and payment" },
  { title: "Payment link", description: "Sent to the player" },
  { title: "Receipt", description: "Player pays and uploads" },
  { title: "Approval", description: "Admin reviews" },
];

export type OnboardingProgress = { steps: readonly ProgressStep[]; current: number; error: boolean };

const withDescription = (index: number, description: string) => ONBOARDING_STEPS.map((step, at) => at === index ? { ...step, description } : step);

/**
 * Where a saved registration is in the flow, from its status and its latest payment link (null when none was made yet).
 * - awaiting_payment: no link, or a revoked one, is step 2; a link that failed to send or expired is step 2 needing attention; a live or used link is step 3.
 * - pending_review is step 4; approved is past the end (all complete).
 * - changes_requested goes back to step 1, needing attention (the details are corrected and saved again); rejected stops at step 4, needing attention.
 */
export function onboardingProgress(status: RegistrationStatus, link: PaymentLinkState | null): OnboardingProgress {
  switch (status) {
    // The new payment flow (plan 0108, review item 9): Funds received ends onboarding; a proof waits for the check; the card statuses wait for the payment.
    case "funds_received":
    case "approved": return { steps: ONBOARDING_STEPS, current: ONBOARDING_STEPS.length, error: false };
    case "proof_uploaded":
    case "pending_review": return { steps: ONBOARDING_STEPS, current: 3, error: false };
    case "card_requested": return { steps: ONBOARDING_STEPS, current: 1, error: false };
    case "card_link_sent": return { steps: ONBOARDING_STEPS, current: 2, error: false };
    case "rejected": return { steps: withDescription(3, "On hold"), current: 3, error: true };
    case "changes_requested": return { steps: withDescription(0, "Changes requested"), current: 0, error: true };
    case "awaiting_payment":
      if (link === "sent" || link === "unsent" || link === "used") return { steps: ONBOARDING_STEPS, current: 2, error: false };
      if (link === "send_failed") return { steps: withDescription(1, "Email failed: resend"), current: 1, error: true };
      if (link === "expired") return { steps: withDescription(1, "Link expired: resend"), current: 1, error: true };
      return { steps: ONBOARDING_STEPS, current: 1, error: false };
  }
}

/** The blank form (a new registration, or a correction being made): step 1. */
export const FORM_PROGRESS: OnboardingProgress = { steps: ONBOARDING_STEPS, current: 0, error: false };
