import { listApprovals } from "@/server/player-approvals";
import { approvalDeps } from "@/server/player-approvals-runtime";

/** The approval queue for one status. Admins only. */
export async function GET(request: Request) {
  return listApprovals(request, await approvalDeps());
}
