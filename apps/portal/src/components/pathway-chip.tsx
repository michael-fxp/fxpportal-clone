"use client";
import { ProgressStepsPopover } from "@fxp/design-system";
import type { journeyProgress } from "@/lib/onboarding-progress";

/** Issue #543: the pathway chip of Approval Details (`ProgressStepsPopover`, as on Player Detail since #413) with the shared `journeyProgress` wording. */
export function PathwayChip({ progress }: { progress: ReturnType<typeof journeyProgress> }) {
  return <ProgressStepsPopover steps={progress.steps} current={progress.current} states={progress.states} label="Onboarding progress" heading="Pathway" />;
}
