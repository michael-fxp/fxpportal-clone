import { saveBilling } from "@/server/plan-billing";
import { flowDeps } from "@/server/payment-flow-runtime";
import { sessionUser } from "@/server/session-user";

/** Issue #686 (O4): the closer who onboarded the player, or an admin, changes the Billing details until the payer sends the invoice details. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return saveBilling(request, await flowDeps(request.url), await sessionUser(request), (await params).id);
}
