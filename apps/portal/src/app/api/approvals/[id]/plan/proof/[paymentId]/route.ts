import { proofFile } from "@/server/payment-flow";
import { flowDeps, sessionUser } from "@/server/payment-flow-runtime";

/** A stored proof of payment, for a funds reviewer (plan 0108). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string; paymentId: string }> }) {
  const { id, paymentId } = await params;
  return proofFile(request, await flowDeps(request.url), await sessionUser(request), id, paymentId);
}
