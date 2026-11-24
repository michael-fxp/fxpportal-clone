import { requestReopen } from "@/server/payment-flow";
import { flowDeps, sessionUser } from "@/server/payment-flow-runtime";

/** Issue #185: the player's one request to reopen an expired offer. The scheduled job reopens it 25 minutes later. */
export async function POST(request: Request) {
  return requestReopen(request, await flowDeps(request.url), await sessionUser(request));
}
