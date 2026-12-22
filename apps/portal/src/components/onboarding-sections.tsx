import { DashboardHeader, Skeleton } from "@fxp/design-system";
import { canOnboard } from "@/lib/hubs";
import { journeyProgress } from "@/lib/onboarding-progress";
import { ONBOARDING_TITLE } from "@/lib/onboarding-sections";
import { withDefaults } from "@/lib/onboarding";
import type { OnboardingAnswers } from "@/lib/onboarding";
import { todayIn } from "@/lib/payment-plan";
import { can } from "@/lib/permissions";
import { sectionUser } from "@/server/app-gate";
import type { SectionGuard } from "@/server/app-gate";
import { correctionPrefill } from "@/server/correction-prefill";
import { db } from "@/server/db";
import { fixedPricesForForm } from "@/server/fixed-prices";
import { ghlConfig } from "@/server/ghl";
import { afterResponse } from "@/server/ghl-copy-runtime";
import { listLines } from "@/server/line-library";
import { flowEnabled } from "@/server/payment-flow-runtime";
import { bookFor } from "@/server/price-book";
import { envValue } from "@/server/runtime-env";
import { OnboardingForm } from "./onboarding-form";
import { OnboardingSteps } from "./onboarding-steps";

/** A submission ID in `?from=`; anything else opens the empty form. */
export const CORRECTION_ID = /^[A-Za-z0-9-]{1,64}$/;

/**
 * Onboarding form (plans 0026, 0033, 0050, 0067: no payment method or receipt) for admins and closers. `from`: a submission the approver sent back to this account
 * (plan 0031) opens the form with its answers; anything else opens the empty form.
 * Issue #539 (PRD #535, decisions 3, 6 and 11, design (a)): a correction (`from`) is the only part of the page that may read GHL (the parent prefill, issue #455 PR 2),
 * so the page streams this section in its own Suspense (`ONBOARDING_PLACEHOLDER`) for it, and the shell and the page title never wait for GHL. The contact comes copy first
 * (`correctionPrefill` with the D1 copy); a lead with no copy (the usual case) is read live, here. The section runs the per-request guard (`sectionUser`) itself.
 */
export async function OnboardingFormSection({ from, guard = sectionUser }: { from?: string; guard?: SectionGuard } = {}) {
  const user = await guard({ unlocked: true });
  if (!user || !canOnboard(user.role)) return null;
  let initial: OnboardingAnswers | undefined, prefilled: string[] = [];
  if (from && CORRECTION_ID.test(from)) {
    const database = await db();
    const row = await database.prepare("SELECT answers_json, ghl_contact_id FROM onboarding_submissions s WHERE s.id = ? AND s.submitted_by_user_id = ? AND s.status = 'changes_requested' AND NOT EXISTS (SELECT 1 FROM onboarding_submissions r WHERE r.resubmitted_from = s.id)")
      .bind(from, user.id).first<{ answers_json: string; ghl_contact_id: string | null }>();
    // The consent tick is not carried over: the person sending the correction confirms it again.
    if (row) initial = { ...withDefaults(JSON.parse(row.answers_json) as Partial<OnboardingAnswers>), consent: false };
    // Issue #455 PR 2 (decision 13): Parent Name and Parent Email Address fill from the contact's parent fields where the sent-back answers are empty. GHL is only read.
    if (row && initial) ({ answers: initial, filled: prefilled } = await correctionPrefill(initial, row.ghl_contact_id, ghlConfig, { database, defer: afterResponse }));
  }
  const correcting = initial !== undefined;
  // Plan 0108 (item 13): with the switch on, a new registration is the closer setup of the new payment flow. A correction of an old registration keeps the old form.
  const newFlow = !correcting && await flowEnabled(await db());
  // Issue #152: the strategy call date defaults to today in the business time zone.
  // Issue #174: the program and price dropdowns show only this account's Price Book list.
  const book = newFlow ? await bookFor(await db(), user) : [];
  // Issue #705: the price strip shows a fixed-price currency in that currency (issue #257), so the form gets the fixed full prices of its rows.
  const fixedPrices = newFlow ? await fixedPricesForForm(await db(), book) : [];
  // Issue #199: the struggle picker offers the Line library's active rows.
  const lines = newFlow ? await listLines(await db()) : undefined;
  const businessToday = todayIn((await envValue("BUSINESS_TIME_ZONE").catch(() => undefined)) || "Asia/Manila", Date.now());
  // Issue #371: the form draws the page header (title and subtitle) above the journey tracker.
  return (
    <OnboardingForm initial={initial} detailBase={can(user, "registrations.all") ? "/approvals" : "/closers"} replaces={correcting ? from : undefined} prefilled={prefilled} newFlow={newFlow} businessToday={businessToday} book={book} fixedPrices={fixedPrices} lines={lines}
      journey={<OnboardingSteps horizontal progress={journeyProgress({ status: correcting ? "changes_requested" : "draft", link: null, cv: null, video: null })} />} />
  );
}

/**
 * The correction form's placeholder (decisions 4 and 8): the page title and subtitle as the form draws them, the journey tracker, the correction heading, and the old
 * form's 2 section cards (Player details, Payment and consent), so the page does not move when the form arrives.
 */
export const ONBOARDING_PLACEHOLDER = (
  <div className="admin-grid onboarding-page" aria-busy="true">
    <DashboardHeader {...ONBOARDING_TITLE} />
    <OnboardingSteps horizontal progress={journeyProgress({ status: "changes_requested", link: null, cv: null, video: null })} />
    <h2>Correct Player Onboarding</h2>
    <div className="form-sections">
      <Skeleton height={1040} label="Loading the registration" />
      <Skeleton height={520} />
    </div>
  </div>
);
