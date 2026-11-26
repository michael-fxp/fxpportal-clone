import { redirect } from "next/navigation";
import { OnboardingForm } from "@/components/onboarding-form";
import { OnboardingSteps } from "@/components/onboarding-steps";
import { journeyProgress } from "@/lib/onboarding-progress";
import { canOnboard } from "@/lib/hubs";
import { withDefaults } from "@/lib/onboarding";
import type { OnboardingAnswers } from "@/lib/onboarding";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { flowEnabled } from "@/server/payment-flow-runtime";
import { envValue } from "@/server/runtime-env";
import { todayIn } from "@/lib/payment-plan";
import { bookFor } from "@/server/price-book";
import { listLines } from "@/server/line-library";
import { can } from "@/lib/permissions";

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
  // Plan 0108 (item 13): with the switch on, a new registration is the closer setup of the new payment flow. A correction of an old registration keeps the old form.
  const newFlow = !correcting && await flowEnabled(await db());
  // Issue #152: the strategy call date defaults to today in the business time zone.
  // Issue #174: the program and price dropdowns show only this account's Price Book list.
  const book = newFlow ? await bookFor(await db(), current.user) : [];
  // Issue #199: the struggle picker offers the Line library's active rows.
  const lines = newFlow ? await listLines(await db()) : undefined;
  const businessToday = todayIn((await envValue("BUSINESS_TIME_ZONE").catch(() => undefined)) || "Asia/Manila", Date.now());
  return (
    <div className="admin-grid">
      <h1 className="sr-only">Onboard player</h1>
      <OnboardingSteps progress={journeyProgress({ status: correcting ? "changes_requested" : "draft", link: null, cv: null, video: null })} />
      <div className="admin-grid">
        {correcting && <h2>Correct Player Onboarding</h2>}
        <OnboardingForm initial={initial} detailBase={can(current.user, "registrations.all") ? "/approvals" : "/closers"} replaces={correcting ? from : undefined} newFlow={newFlow} businessToday={businessToday} book={book} lines={lines} />
      </div>
    </div>
  );
}
