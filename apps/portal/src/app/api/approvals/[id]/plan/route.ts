import { planAction } from "@/server/payment-flow";
import { flowDeps } from "@/server/payment-flow-runtime";
import { sessionUser } from "@/server/session-user";

/** The funds reviewer's actions on a new-flow registration (plan 0108): split approval, proof checked or rejected, record payment, Funds received. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return planAction(request, await flowDeps(request.url), await sessionUser(request), (await params).id);
}
