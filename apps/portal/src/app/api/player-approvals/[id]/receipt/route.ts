import { getReceipt } from "@/server/player-approvals";
import { approvalDeps } from "@/server/player-approvals-runtime";

/** The private receipt, inline, for admins, and for the closer who onboarded the player. Never cached, no public URL. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return getReceipt(request, await approvalDeps(), (await params).id);
}
