import { sendApprovalPaymentLink } from "@/server/player-approvals";
import { approvalDeps } from "@/server/player-approvals-runtime";
import { issueDeps } from "@/server/payment-links-runtime";

/** Send (or send again) the player's one-time payment link from the review page. Admins only; see src/server/player-approvals.ts and src/server/payment-links.ts. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const deps = await approvalDeps();
  return sendApprovalPaymentLink(request, deps, (await params).id, () => issueDeps(deps.database, request.url));
}
