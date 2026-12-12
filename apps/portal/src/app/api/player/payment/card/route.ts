import { requestCard } from "@/server/payment-flow";
import { flowDeps } from "@/server/payment-flow-runtime";
import { sessionUser } from "@/server/session-user";

/** Closed by issue #180 (no card on request): answers 410 and writes nothing. A funds reviewer issues a card link from the registration instead. */
export async function POST(request: Request) {
  return requestCard(request, await flowDeps(request.url), await sessionUser(request));
}
