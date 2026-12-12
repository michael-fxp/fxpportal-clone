import { setOfferExpiry } from "@/server/payment-flow";
import { flowDeps } from "@/server/payment-flow-runtime";
import { sessionUser } from "@/server/session-user";

/** A new offer expiry date for an unpaid new-flow offer (plan 0108, phase 3, item 6): the closer who sent the setup, or an admin. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return setOfferExpiry(request, await flowDeps(request.url), await sessionUser(request), (await params).id);
}
