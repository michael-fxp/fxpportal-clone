import { redirect } from "next/navigation";
import { CloserTabs } from "@/components/closer-tabs";
import { OnboardingForm } from "@/components/onboarding-form";
import { canOnboard } from "@/lib/hubs";
import { withDefaults } from "@/lib/onboarding";
import type { OnboardingAnswers } from "@/lib/onboarding";
import { session } from "@/server/auth";
import { db } from "@/server/db";

export const dynamic = "force-dynamic";

/**
 * Onboarding tab of Closers (plans 0026, 0033) for admins and closers. Other roles go to /forbidden; the onboarding API checks every request.
 * `?from=<id>` opens the form with the answers of a submission the approver sent back, for the account that sent it (plan 0031). Anything else opens the empty form.
 */
export default async function Onboarding({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const current = await session();
  if (!current?.user || !canOnboard(current.user.role)) redirect("/forbidden");
  const { from } = await searchParams;
  let initial: OnboardingAnswers | undefined;
  if (from && /^[A-Za-z0-9-]{1,64}$/.test(from)) {
    const row = await (await db()).prepare("SELECT answers_json FROM onboarding_submissions s WHERE s.id = ? AND s.submitted_by_user_id = ? AND s.status = 'changes_requested' AND NOT EXISTS (SELECT 1 FROM onboarding_submissions r WHERE r.resubmitted_from = s.id)")
      .bind(from, current.user.id).first<{ answers_json: string }>();
    // The consent tick is not carried over: the person sending the correction confirms it again.
    if (row) initial = { ...withDefaults(JSON.parse(row.answers_json) as Partial<OnboardingAnswers>), consent: false };
  }
  const correcting = initial !== undefined;
  return (
    <div className="admin-grid">
      <div className="page-title"><p className="muted">{current.user.role === "admin" ? "Every closer’s players, approvals and balances" : "Your players, their approval status and what is still owed"}</p><h1>Closer Dashboard</h1></div>
      <CloserTabs active="onboarding" />
      <div className="admin-grid">
        {correcting && <h2>Correct Player Onboarding</h2>}
        <p className="muted">{correcting ? "The approver asked for changes. Correct the details, choose the payment receipt again and send it for review." : "Enter the player's details and payment receipt. The submission goes to Player Approvals; the player is not added to Player Management until it is approved."}</p>
        <OnboardingForm initial={initial} replaces={correcting ? from : undefined} />
      </div>
    </div>
  );
}
