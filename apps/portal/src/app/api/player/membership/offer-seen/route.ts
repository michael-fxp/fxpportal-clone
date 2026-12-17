import { flowDeps } from "@/server/payment-flow-runtime";
import { playerApi } from "@/server/portal-context";
import { upgradePopupSeenRoute } from "@/server/upgrade-offers";

/** Issue #363: the Two Window upgrade pop-up was shown, so it is claimed once for the session's own plan. */
export async function POST(request: Request) {
  const deps = await flowDeps(request.url);
  return playerApi(request, async user => upgradePopupSeenRoute(request, { database: deps.database }, user));
}
