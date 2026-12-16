import { requestCard } from "@/server/payment-flow";
import { flowDeps } from "@/server/payment-flow-runtime";
import { playerApi } from "@/server/portal-context";

/** Closed by issue #180 (no card on request): answers 410 and writes nothing. A funds reviewer issues a card link from the registration instead. */
export async function POST(request: Request) {
  return playerApi(request, async user => requestCard(request, await flowDeps(request.url), user));
}
