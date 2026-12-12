import { completePlayerTask } from "@/server/player-tasks";
import { flowDeps } from "@/server/payment-flow-runtime";
import { sessionUser } from "@/server/session-user";

/** The new payment flow's Steps 1 to 5 (plan 0108, review item 10): the player marks the welcome video watched, confirms their details or ticks the rules. */
export async function POST(request: Request) {
  return completePlayerTask(request, await flowDeps(request.url), await sessionUser(request));
}
