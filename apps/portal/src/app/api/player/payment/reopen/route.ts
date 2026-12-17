import { requestReopen } from "@/server/payment-flow";
import { flowDeps } from "@/server/payment-flow-runtime";
import { playerApi } from "@/server/portal-context";

/** Issue #185: the player's one request to reopen an expired offer. The scheduled job reopens it 25 minutes later. */
export async function POST(request: Request) {
  return playerApi(request, async user => requestReopen(request, await flowDeps(request.url), user));
}
