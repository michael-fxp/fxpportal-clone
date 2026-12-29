import type { ProgressStep, ProgressStepState } from "@fxp/design-system";
import { CV_STATUS_LABEL } from "./cv";
import type { CvActor, CvStoredStatus } from "./cv";
import type { PaymentLinkState } from "./payment-link";
import type { RegistrationStatus } from "./player-approvals";
import { cvPhase, onboardingPhase, videoPhase } from "./player-wizard";
import { VIDEO_STATUS_LABEL } from "./video";
import type { VideoStatus } from "./video";

/** The player journey's six stops, shown on the Onboard Player form, the Approvals detail pages, the closer's player page and the admin's player page. */
export const JOURNEY_TITLES = ["Onboarding", "Payment", "CV Upload", "Video Highlights", "Shortlist", "Opportunities"] as const;

export type OnboardingProgress = { steps: readonly ProgressStep[]; current: number; states: readonly ProgressStepState[] };

export type JourneyInput = {
  /** The newest registration's status; "draft" for the blank form; null for a player onboarded before the portal (no registration). */
  status: RegistrationStatus | "draft" | null;
  /** The newest payment link's state, null when none was made. */
  link: PaymentLinkState | null;
  cv: CvStoredStatus | null;
  /** Issue #654: in For Revision, who asked for the change: an admin's request waits on the player, not on the team. */
  cvRevisionBy?: CvActor;
  video: VideoStatus | null;
  /** GHL already has a highlight video link (a video made before the portal). */
  ghlVideo?: boolean;
};

type Stop = { description: string; state: ProgressStepState };

/** The Payment stop: old sub-states become its description; states needing attention are errors. */
function paymentStop(status: JourneyInput["status"], link: PaymentLinkState | null): Stop {
  const current = (description: string): Stop => ({ description, state: "current" });
  const error = (description: string): Stop => ({ description, state: "error" });
  switch (status) {
    case "draft": return { description: "After registration", state: "upcoming" };
    case null: return { description: "Before the portal", state: "complete" };
    case "changes_requested": return { description: "After the correction", state: "upcoming" };
    case "awaiting_payment":
      if (link === "sent" || link === "unsent" || link === "used") return current("Waiting for receipt");
      if (link === "send_failed") return error("Email failed: resend");
      if (link === "expired") return error("Link expired: resend");
      return current("Send the payment link");
    case "pending_review": return current("Receipt in review");
    case "rejected": return error("On hold");
    case "approved": return { description: "Approved", state: "complete" };
    case "card_requested": return current("Card requested");
    case "card_link_sent": return current("Card link sent");
    case "proof_uploaded": return { description: "Proof in check", state: "complete" };
    case "funds_received": return { description: "Funds received", state: "complete" };
  }
}

/** The Onboarding stop (the registration form): being filled in, sent back for changes, or saved. */
function onboardingStop(status: JourneyInput["status"]): Stop {
  if (status === "draft") return { description: "Details being entered", state: "current" };
  if (status === "changes_requested") return { description: "Changes requested", state: "error" };
  return { description: status === null ? "Onboarded before the portal" : "Registered", state: "complete" };
}

const WITH_TEAM = /with the team/i;

function cvStop(status: CvStoredStatus | null, revisionBy?: CvActor): Stop {
  if (!status) return { description: "Not started", state: "upcoming" };
  const label = CV_STATUS_LABEL[status];
  const phase = cvPhase(status, revisionBy);
  if (phase === "done") return { description: label, state: "complete" };
  return { description: phase === "waiting" && !WITH_TEAM.test(label) ? `${label}, with the team` : label, state: "current" };
}

function videoStop(status: VideoStatus | null, ghlVideo: boolean): Stop {
  if (videoPhase(status, ghlVideo) === "done") return { description: status ? VIDEO_STATUS_LABEL[status] : "Done", state: "complete" };
  if (!status) return { description: "Not started", state: "upcoming" };
  return { description: VIDEO_STATUS_LABEL[status], state: status === "files_missing" ? "error" : "current" };
}

/**
 * The player journey as six read-only stops (Onboarding first), built on the wizard's phase helpers so staff and player views agree.
 * Payment is complete once onboarding is done (old flow: approved; new flow: Proof uploaded or Funds received); until then CV and Video are locked.
 * Several stops may be current at once; `current` is the first stop that is not complete.
 */
export function journeyProgress(input: JourneyInput): OnboardingProgress {
  const payment = paymentStop(input.status, input.link);
  const open = input.status !== "draft" && onboardingPhase(input.status) === "done";
  const locked: Stop = { description: "Locked until payment", state: "upcoming" };
  const soon: Stop = { description: "Coming soon", state: "upcoming" };
  // Issue #824: the Shortlist form is live, so not "Coming soon". No status here: staff see nothing of a form sent before the first funds land (issue #819).
  const shortlist: Stop = { description: "The player fills in a form", state: "upcoming" };
  const stops = [onboardingStop(input.status), payment, open ? cvStop(input.cv, input.cvRevisionBy) : locked, open ? videoStop(input.video, input.ghlVideo ?? false) : locked, shortlist, soon];
  const states = stops.map(stop => stop.state);
  const first = states.findIndex(state => state !== "complete");
  return { steps: JOURNEY_TITLES.map((title, index) => ({ title, description: stops[index].description })), current: first === -1 ? stops.length : first, states };
}
