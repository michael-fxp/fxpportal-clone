import { decideApproval } from "@/server/player-approvals";
import { approvalDeps } from "@/server/player-approvals-runtime";

/** Approve, request changes or reject. Only the configured approver; see src/server/player-approvals.ts. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return decideApproval(request, await approvalDeps(), (await params).id);
}
