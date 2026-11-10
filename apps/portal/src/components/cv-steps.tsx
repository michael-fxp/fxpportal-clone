import { Card, ProgressSteps } from "@fxp/design-system";
import type { CvProgress } from "@/lib/cv-progress";

/** The CV workflow's progress steps (plan 0085). `bare` leaves out the card, for use inside a card that already exists (the Assets tab's CV cards). */
export function CvSteps({ progress, bare = false }: { progress: CvProgress; bare?: boolean }) {
  const steps = <ProgressSteps label="CV progress" steps={progress.steps} current={progress.current} error={progress.error} />;
  return bare ? steps : <Card>{steps}</Card>;
}
