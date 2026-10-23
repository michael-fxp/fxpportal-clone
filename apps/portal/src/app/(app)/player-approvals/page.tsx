import { redirect } from "next/navigation";
import { PlayerApprovalsPage } from "@/components/player-approvals-page";
import { canView } from "@/lib/player-approvals";
import { session } from "@/server/auth";

export const dynamic = "force-dynamic";

/** Player Approvals queue. Admins only; only the approver decides. */
export default async function PlayerApprovals() {
  const current = await session();
  if (!current?.user || !canView(current.user)) redirect("/forbidden");
  return <PlayerApprovalsPage />;
}
