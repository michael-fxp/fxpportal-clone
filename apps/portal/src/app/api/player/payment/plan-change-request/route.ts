import { requestPlanChange } from "@/server/plan-change-request";
import { flowDeps } from "@/server/payment-flow-runtime";
import { sessionUser } from "@/server/session-user";

/** Issue #359: the player's "Request a change to my plan" (a staff task and a notice; the plan itself changes only through staff). */
export async function POST(request: Request) {
  return requestPlanChange(request, await flowDeps(request.url), await sessionUser(request));
}
