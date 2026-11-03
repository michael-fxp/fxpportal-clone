import { listApprovals } from "@/server/player-approvals";
import { approvalDeps } from "@/server/player-approvals-runtime";

/** The approval queue for one status. Admins, and closers for their own submissions (plan 0053). */
export async function GET(request: Request) {
  return listApprovals(request, await approvalDeps());
}
