import { Card, ProgressSteps } from "@fxp/design-system";
import type { OnboardingProgress } from "@/lib/onboarding-progress";

/**
 * The player journey's five stops in a card, read only (form, Approvals detail and the closer's player page).
 * `bare`: no card, the stops in one row with their titles beside the markers, for the foot of the admin Player Detail header (the Stitch mockup).
 */
export function OnboardingSteps({ progress, bare = false }: { progress: OnboardingProgress; bare?: boolean }) {
  const steps = <ProgressSteps label="Player progress" steps={progress.steps} current={progress.current} states={progress.states} size={bare ? "inline" : "default"} />;
  return bare ? steps : <Card>{steps}</Card>;
}
