import { redirect } from "next/navigation";
import { PlayerApprovalDetail } from "@/components/player-approval-detail";
import { canView } from "@/lib/player-approvals";
import { session } from "@/server/auth";

export const dynamic = "force-dynamic";

/** One submission: review details and, for the approver, the decision. */
export default async function PlayerApprovalReview({ params }: { params: Promise<{ id: string }> }) {
  const current = await session();
  if (!current?.user || !canView(current.user)) redirect("/forbidden");
  return <PlayerApprovalDetail id={(await params).id} />;
}
