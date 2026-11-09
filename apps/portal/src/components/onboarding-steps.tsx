import { Card, ProgressSteps } from "@fxp/design-system";
import type { OnboardingProgress } from "@/lib/onboarding-progress";

/** The onboarding flow's progress steps in a card (form, Approvals detail and the closer's player page). */
export function OnboardingSteps({ progress }: { progress: OnboardingProgress }) {
  return <Card className="onboarding-steps-card"><ProgressSteps label="Onboarding progress" steps={progress.steps} current={progress.current} error={progress.error} /></Card>;
}
