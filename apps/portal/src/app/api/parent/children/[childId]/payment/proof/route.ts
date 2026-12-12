import { flowDeps } from "@/server/payment-flow-runtime";
import { parentSessionUser } from "@/server/session-user";
import { parentUploadProof } from "@/server/parent-view";

/**
 * Issue #502 (PR B): a parent sends the proof of the first payment on their linked child's unpaid new-flow plan (multipart, the same parts as /api/player/payment/proof).
 * Any other child, plan or state is refused (403); the plan events name the parent.
 */
export async function POST(request: Request, { params }: { params: Promise<{ childId: string }> }) {
  const { childId } = await params;
  return parentUploadProof(request, await flowDeps(request.url), await parentSessionUser(request), childId);
}
