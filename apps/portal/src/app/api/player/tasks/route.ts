import { completePlayerTask } from "@/server/player-tasks";
import { flowDeps } from "@/server/payment-flow-runtime";
import { playerApi } from "@/server/portal-context";

/** The new payment flow's Steps 1 to 5 (plan 0108, review item 10): the player marks the welcome video watched, confirms their details or ticks the rules. */
export async function POST(request: Request) {
  return playerApi(request, async user => completePlayerTask(request, await flowDeps(request.url), user));
}
