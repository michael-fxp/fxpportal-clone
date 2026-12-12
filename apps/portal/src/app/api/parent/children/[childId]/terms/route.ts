import { flowDeps } from "@/server/payment-flow-runtime";
import { parentSessionUser } from "@/server/session-user";
import { parentAcceptTerms } from "@/server/parent-view";

/** QA F1 (#502 PR B): a linked parent agrees to the Terms of Service for the child when the payment matched before any proof. Any other parent or plan: 403. */
export async function POST(request: Request, { params }: { params: Promise<{ childId: string }> }) {
  const { childId } = await params;
  return parentAcceptTerms(request, await flowDeps(request.url), await parentSessionUser(request), childId);
}
