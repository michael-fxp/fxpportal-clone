import { Card, ProgressSteps } from "@fxp/design-system";
import type { OnboardingProgress } from "@/lib/onboarding-progress";

/** The player journey's five stops in a card, read only (form, Approvals detail, the closer's player page and the admin's player page). */
export function OnboardingSteps({ progress }: { progress: OnboardingProgress }) {
  return <Card><ProgressSteps label="Player progress" steps={progress.steps} current={progress.current} states={progress.states} /></Card>;
}
