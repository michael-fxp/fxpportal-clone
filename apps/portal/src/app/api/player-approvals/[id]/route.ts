import { getApproval } from "@/server/player-approvals";
import { approvalDeps } from "@/server/player-approvals-runtime";

/** One submission with its review sections, repeats and decision history. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return getApproval(request, await approvalDeps(), (await params).id);
}
