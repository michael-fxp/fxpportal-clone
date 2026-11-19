import { redirect } from "next/navigation";
import { PlayerApprovalDetail } from "@/components/player-approval-detail";
import { PaymentPlanReview } from "@/components/payment-plan-review";
import { canViewApprovals } from "@/lib/player-approvals";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { isFundsReviewer, planReview } from "@/server/payment-flow";

export const dynamic = "force-dynamic";

/**
 * One submission: review details and, for the approver, the decision. Closers see their own, read only (plan 0053).
 * A new-flow registration (plan 0108) shows its payment plan instead: the setup, the proofs, the payment record and Funds received, with actions for funds reviewers only.
 */
export default async function PlayerApprovalReview({ params }: { params: Promise<{ id: string }> }) {
  const current = await session();
  if (!current?.user || !canViewApprovals(current.user)) redirect("/forbidden");
  const { id } = await params, database = await db(), user = current.user;
  const reviewer = user.role === "admin" && await isFundsReviewer(database, user.id);
  const review = await planReview(database, id, { id: user.id, reviewer, owner: user.role === "admin" ? undefined : user.id, admin: user.role === "admin" && user.status === "active" });
  if (review) return <PaymentPlanReview initial={review} />;
  return <PlayerApprovalDetail id={id} />;
}
