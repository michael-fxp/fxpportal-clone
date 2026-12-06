import { redirect } from "next/navigation";
import { PlayerApprovalDetail } from "@/components/player-approval-detail";
import { PaymentPlanReview } from "@/components/payment-plan-review";
import { canViewApprovals } from "@/lib/player-approvals";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { planReview } from "@/server/payment-flow";
import { airwallexWebLinks, flowDeps } from "@/server/payment-flow-runtime";
import { invoicingOn } from "@/server/zoho-books";
import { ContactLog } from "@/components/contact-log";
import { canSeeContactLog, contactLogEntries } from "@/server/contact-log";
import { can } from "@/lib/permissions";
import { canWithSettings } from "@/server/permissions";
import { submissionReadiness } from "@/server/staff-readiness";
import { StaffReadinessCard } from "@/components/staff-readiness";
import { bookFor } from "@/server/price-book";
import { openPlanChangeApproval, planVersions } from "@/server/plan-change";
import type { PlanReview } from "@/server/payment-flow";

export const dynamic = "force-dynamic";

/**
 * One submission: review details and, for the approver, the decision. Closers see their own, read only (plan 0053).
 * Both end with the contact log (issue #181).
 * A new-flow registration (plan 0108) shows its payment plan instead: the setup, the proofs, the payment record and Funds received, with actions for funds reviewers only.
 */
export default async function PlayerApprovalReview({ params }: { params: Promise<{ id: string }> }) {
  const current = await session();
  if (!current?.user || !canViewApprovals(current.user)) redirect("/forbidden");
  const { id } = await params, database = await db(), user = current.user;
  const reviewer = await canWithSettings(database, user, "funds.review"), zone = (await flowDeps()).zone;
  const approver = reviewer && await canWithSettings(database, user, "funds.approve");
  const review = await planReview(database, id, { id: user.id, reviewer, approver, owner: can(user, "registrations.all") ? undefined : user.id, admin: can(user, "registrations.all") && user.status === "active", welcomePack: can(user, "welcomePack.manage") && user.status === "active" }, { zone });
  // Issue #181: the contact log (WhatsApp taps and staff notes) under both the new-flow and the v1 detail, for admins and the closer who onboarded the player.
  const log = await canSeeContactLog(database, user, id) ? <ContactLog id={id} initial={await contactLogEntries(database, id)} /> : null;
  // Issue #285: the invoice copy follows the ZOHO_BOOKS_ENABLED switch (unset or unreadable is off).
  // Issue #337, PR D: "Change plan" for the closer who onboarded the player (planReview already scoped `owner`) or an admin, while the plan waits for payment with no proof.
  const planChange = review && can(user, "plans.change") && user.status === "active" && changeable(review)
    ? { book: await bookFor(database, user), start: startOf(review), versions: await planVersions(database, id), approval: await openPlanChangeApproval(database, id) } : undefined;
  // Issue #250: the player's Window ready score (read only) for the same viewers as the review (admins, the closer who onboarded the player). Old flow or a failed read: nothing.
  const readiness = review ? await submissionReadiness(database, user, id) : null;
  // Issue #448: the Airwallex links (convert task balance, conversion on the evidence log) for funds reviewers only, who see the payment tasks.
  const airwallex = review && reviewer ? await airwallexWebLinks() : null;
  if (review) return <><PaymentPlanReview initial={review} invoicing={await invoicingOn()} planChange={planChange} airwallex={airwallex} readiness={readiness ? <StaffReadinessCard view={readiness} zone={zone} /> : undefined} />{log}</>;
  return <><PlayerApprovalDetail id={id} />{log}</>;
}

/** Decision 11: Awaiting payment, nothing paid and no proof waiting or recorded. The server checks again on save. */
const changeable = (review: PlanReview) => review.status === "awaiting_payment" && !review.fundsReceivedAt && !review.paidInFullCard && !review.paidInFull && review.payments.every(payment => !!payment.rejectedAt);
/** The form starts from the plan as it is: its row, its payment option (a schedule is Custom) and, for Custom, its instalments. */
function startOf(review: PlanReview) {
  const schedule = review.split?.schedule ?? [], custom = schedule.length > 0;
  return {
    package: review.package, priceRowId: review.priceRowId ?? "", paymentOption: custom ? "custom" : review.paymentOption === "split" ? "split" : "full", customAmount: "", splitFirst: "", splitSecond: "",
    instalments: custom ? JSON.stringify(schedule.map(item => ({ amount: item.amount.replace(/[^0-9.]/g, ""), dueOn: item.dueOn }))) : "",
  };
}
