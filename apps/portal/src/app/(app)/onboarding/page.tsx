import Link from "next/link";
import { redirect } from "next/navigation";
import { Icon } from "@fxp/design-system";
import { OnboardingForm } from "@/components/onboarding-form";
import { OnboardingSteps } from "@/components/onboarding-steps";
import { FORM_PROGRESS, onboardingProgress } from "@/lib/onboarding-progress";
import { canOnboard } from "@/lib/hubs";
import { withDefaults } from "@/lib/onboarding";
import type { OnboardingAnswers } from "@/lib/onboarding";
import { session } from "@/server/auth";
import { db } from "@/server/db";

export const dynamic = "force-dynamic";

/**
 * Onboarding form (plans 0026, 0033, 0050, 0067: no payment method or receipt) for admins and closers, reached from the Onboard Player sidebar item (plan 0065: `/onboarding`; it was `/closers/onboarding`); it has no tab strip, so the page links back to Players (admins) or the Closer Dashboard (closers). Other roles go to /forbidden; the onboarding API checks every request.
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
  // Admins have no Closer Dashboard: their way back is Players (plan 0065).
  const back = current.user.role === "admin" ? { href: "/players", label: "Back to Players" } : { href: "/closers", label: "Back to Closer Dashboard" };
  return (
    <div className="admin-grid">
      <div className="page-title">
        <Link className="back-link" href={back.href}><Icon name="left" size={16} /> {back.label}</Link>
        <h1>Onboard player</h1>
        <p className="muted">{correcting ? "The approver asked for changes. Correct the details and save them, then send the player a new payment link so they can upload their receipt again." : "Enter the player's details, then send them a payment link. The player pays and uploads their own receipt, and the registration goes to Approvals. Until it is approved, the saved registration is listed on the Players Onboarding tab."}</p>
      </div>
      <OnboardingSteps progress={correcting ? onboardingProgress("changes_requested", null) : FORM_PROGRESS} />
      <div className="admin-grid">
        {correcting && <h2>Correct Player Onboarding</h2>}
        <OnboardingForm initial={initial} detailBase={current.user.role === "admin" ? "/approvals" : "/closers"} replaces={correcting ? from : undefined} />
      </div>
    </div>
  );
}
