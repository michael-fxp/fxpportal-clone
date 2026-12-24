import { flowDeps } from "@/server/payment-flow-runtime";
import { choosePayEarly } from "@/server/pay-early";
import { playerApi } from "@/server/portal-context";

/** Issue #762: "Pay the rest now": the player chose to pay the instalment now payable early. */
export async function POST(request: Request) {
  return playerApi(request, async user => choosePayEarly(request, await flowDeps(request.url), user));
}
