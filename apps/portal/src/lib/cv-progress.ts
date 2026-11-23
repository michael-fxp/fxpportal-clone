import type { ProgressStep } from "@fxp/design-system";
import type { CvActor, CvSource, CvStatus } from "./cv";

/**
 * The CV workflow as four steps (plan 0085), one list for both sources: the CV is added, the team checks or prepares it, the player reviews it, it is approved.
 * An own CV skips the player's review, which reads "Not needed" once approved. No step mentions a link: that step comes with plan 0077.
 */
export const CV_STEPS: Record<CvActor, readonly ProgressStep[]> = {
  player: [
    { title: "Complete CV form", description: "Fill in the FUTXPERFORM CV form" },
    { title: "Team check", description: "We check your generated CV for accuracy" },
    { title: "Your review", description: "Review or update if requested" },
    { title: "Approved", description: "Your FXP CV is live" },
  ],
  admin: [
    { title: "CV submitted", description: "Player fills in the FXP CV form" },
    { title: "Accuracy check", description: "Review and approve the generated CV" },
    { title: "Player review", description: "Optional player check" },
    { title: "Approved", description: "Done" },
  ],
};

export type CvProgress = { steps: readonly ProgressStep[]; current: number; error: boolean };

const withDescription = (actor: CvActor, index: number, description: string) => CV_STEPS[actor].map((step, at) => at === index ? { ...step, description } : step);

/** Where a CV is, from its status, its source and who reads the steps. `revision_requested` is the normal loop, not an error. */
export function cvProgress(status: CvStatus, source: CvSource, actor: CvActor): CvProgress {
  const steps = CV_STEPS[actor], player = actor === "player";
  switch (status) {
    case "not_started": return { steps, current: 0, error: false };
    case "own_failed": return { steps: withDescription(actor, 0, "Needs a change: upload again or use the form"), current: 0, error: true };
    case "form_sent": return { steps: withDescription(actor, 0, player ? "Fill in the CV form" : "Waiting on the form"), current: 0, error: false };
    case "own_check": return { steps: withDescription(actor, 1, player ? "Quick check of your CV" : "Check the player's PDF"), current: 1, error: false };
    case "for_review": return { steps, current: 1, error: false };
    case "revision_requested": return { steps: withDescription(actor, 1, player ? "Making your changes" : "Change requested"), current: 1, error: false };
    case "ready_for_player": return { steps, current: 2, error: false };
    case "approved": return { steps: source === "own" ? withDescription(actor, 2, "Not needed") : steps, current: steps.length, error: false };
  }
}
