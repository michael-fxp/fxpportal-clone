import { requestCard } from "@/server/payment-flow";
import { flowDeps, sessionUser } from "@/server/payment-flow-runtime";

/** The player's card request (plan 0108, plan 2): reason, both ticks. Awaiting payment only, before the first payment and the offer expiry. */
export async function POST(request: Request) {
  return requestCard(request, await flowDeps(request.url), await sessionUser(request));
}
