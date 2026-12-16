import { Suspense } from "react";
import { redirect } from "next/navigation";
import { CORRECTION_ID, ONBOARDING_PLACEHOLDER, OnboardingFormSection } from "@/components/onboarding-sections";
import { canOnboard } from "@/lib/hubs";
import { session } from "@/server/auth";

export const dynamic = "force-dynamic";

/**
 * Onboarding form (plans 0026, 0033, 0050, 0067: no payment method or receipt) for admins and closers, reached from the Onboard Player sidebar item (plan 0065: `/onboarding`; it was `/closers/onboarding`); it has no tab strip, so the page links back to Players (admins) or the Closer Dashboard (closers). Other roles go to /forbidden; the onboarding API checks every request.
 * `?from=<id>` opens the form with the answers of a submission the approver sent back, for the account that sent it (plan 0031). Anything else opens the empty form.
 * Issue #539 (PRD #535, AC 6, design (a)): the page reads only the session here. The form is `OnboardingFormSection`; a correction, the only form that may read GHL
 * (the parent prefill), streams in its own Suspense with a fitted placeholder that already draws the page title, so neither the shell nor the title waits for GHL.
 */
export default async function Onboarding({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const current = await session();
  if (!current?.user || !canOnboard(current.user.role)) redirect("/forbidden");
  const { from } = await searchParams;
  if (from && CORRECTION_ID.test(from)) return <Suspense fallback={ONBOARDING_PLACEHOLDER}><OnboardingFormSection from={from} /></Suspense>;
  return <OnboardingFormSection />;
}
