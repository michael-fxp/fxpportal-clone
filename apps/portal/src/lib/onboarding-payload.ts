import type { OnboardingAnswers } from "./onboarding";
import type { SetupAnswers } from "./payment-plan";
import { payerContactPatch } from "./registration";

/**
 * Issue #705: what the Onboard Player form checks and sends, in one place so the redesigned page and the old one build the same request. In the new flow the answers carry the
 * payer's contact (`payerContactPatch`); `setup` is sent only in the new flow and `from` only for a correction. The form (and its tests) call these, never rebuild them.
 */
export function sentAnswers(answers: OnboardingAnswers, setup: SetupAnswers, newFlow: boolean): OnboardingAnswers {
  return newFlow ? { ...answers, ...payerContactPatch(setup) } : answers;
}

/** The three text parts of the multipart request to `/api/onboarding`, by field name. Absent parts are left out. */
export function onboardingParts({ answers, setup, newFlow, replaces }: { answers: OnboardingAnswers; setup: SetupAnswers; newFlow: boolean; replaces?: string }): Record<"answers" | "from" | "setup", string | undefined> {
  return { answers: JSON.stringify(sentAnswers(answers, setup, newFlow)), from: replaces || undefined, setup: newFlow ? JSON.stringify(setup) : undefined };
}

/** The request body as the form posts it. */
export function onboardingBody(input: Parameters<typeof onboardingParts>[0]): FormData {
  const body = new FormData();
  for (const [name, value] of Object.entries(onboardingParts(input))) if (value !== undefined) body.set(name, value);
  return body;
}
