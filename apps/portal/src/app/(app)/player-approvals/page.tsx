import { redirect } from "next/navigation";
import { PlayerApprovalsPage } from "@/components/player-approvals-page";
import { canViewApprovals } from "@/lib/player-approvals";
import { session } from "@/server/auth";

export const dynamic = "force-dynamic";

/** Player Approvals queue. Admins, and closers (read only, their own submissions, plan 0053); only the approver decides. */
export default async function PlayerApprovals() {
  const current = await session();
  if (!current?.user || !canViewApprovals(current.user)) redirect("/forbidden");
  return <PlayerApprovalsPage readOnly={current.user.role !== "admin"} />;
}
