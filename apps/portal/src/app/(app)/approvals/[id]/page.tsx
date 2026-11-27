import { redirect } from "next/navigation";
import { PlayerApprovalDetail } from "@/components/player-approval-detail";
import { PaymentPlanReview } from "@/components/payment-plan-review";
import { canViewApprovals } from "@/lib/player-approvals";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { planReview } from "@/server/payment-flow";
import { flowDeps } from "@/server/payment-flow-runtime";
import { invoicingOn } from "@/server/zoho-books";
import { ContactLog } from "@/components/contact-log";
import { canSeeContactLog, contactLogEntries } from "@/server/contact-log";
import { can } from "@/lib/permissions";
import { canWithSettings } from "@/server/permissions";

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
  const reviewer = await canWithSettings(database, user, "funds.review");
  const review = await planReview(database, id, { id: user.id, reviewer, owner: can(user, "registrations.all") ? undefined : user.id, admin: can(user, "registrations.all") && user.status === "active", welcomePack: can(user, "welcomePack.manage") && user.status === "active" }, { zone: (await flowDeps()).zone });
  // Issue #181: the contact log (WhatsApp taps and staff notes) under both the new-flow and the v1 detail, for admins and the closer who onboarded the player.
  const log = await canSeeContactLog(database, user, id) ? <ContactLog id={id} initial={await contactLogEntries(database, id)} /> : null;
  // Issue #285: the invoice copy follows the ZOHO_BOOKS_ENABLED switch (unset or unreadable is off).
  if (review) return <><PaymentPlanReview initial={review} invoicing={await invoicingOn()} />{log}</>;
  return <><PlayerApprovalDetail id={id} />{log}</>;
}
