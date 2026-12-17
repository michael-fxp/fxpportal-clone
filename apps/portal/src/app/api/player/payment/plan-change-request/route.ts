import { requestPlanChange } from "@/server/plan-change-request";
import { flowDeps } from "@/server/payment-flow-runtime";
import { playerApi } from "@/server/portal-context";

/** Issue #359: the player's "Request a change to my plan" (a staff task and a notice; the plan itself changes only through staff). */
export async function POST(request: Request) {
  return playerApi(request, async user => requestPlanChange(request, await flowDeps(request.url), user));
}
