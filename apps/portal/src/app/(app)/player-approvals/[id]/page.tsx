import { redirect } from "next/navigation";
import { PlayerApprovalDetail } from "@/components/player-approval-detail";
import { canViewApprovals } from "@/lib/player-approvals";
import { session } from "@/server/auth";

export const dynamic = "force-dynamic";

/** One submission: review details and, for the approver, the decision. Closers see their own, read only (plan 0053). */
export default async function PlayerApprovalReview({ params }: { params: Promise<{ id: string }> }) {
  const current = await session();
  if (!current?.user || !canViewApprovals(current.user)) redirect("/forbidden");
  return <PlayerApprovalDetail id={(await params).id} />;
}
