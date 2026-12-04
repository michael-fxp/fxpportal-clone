import { Card, ProgressSteps } from "@fxp/design-system";
import type { OnboardingProgress } from "@/lib/onboarding-progress";

/** The player journey's stops in a card, read only (form, Approvals detail and the closer's player page). The admin Player Detail header uses a chip instead (issue #413). */
export function OnboardingSteps({ progress, horizontal = false }: { progress: OnboardingProgress; horizontal?: boolean }) {
  return (
    <Card className={horizontal ? "onboarding-steps" : undefined}>
      <ProgressSteps label="Player progress" orientation={horizontal ? "horizontal" : "auto"} steps={progress.steps} current={progress.current} states={progress.states} />
    </Card>
  );
}
