import { playerApi } from "@/server/portal-context";
import { flowDeps } from "@/server/payment-flow-runtime";
import { ownPlayerProfile, ownPlayerSteps } from "@/server/own-player-page";
import { fitContext, playerRequestRoute } from "@/server/opportunity-requests";
import { playerIsLive } from "@/server/player-stage";

/** Issue #231: a live player requests an open opportunity that fits them (`{ opportunityId, confirmed: true }`). The account is the session's, never the body's. */
export async function POST(request: Request) {
  const deps = await flowDeps();
  return playerApi(request, async user => playerRequestRoute(request, { database: deps.database, zone: deps.zone }, user,
    async () => !!user && playerIsLive(deps.database, user.id, await ownPlayerSteps()),
    async () => fitContext(deps.database, user!.id, await ownPlayerProfile(), deps.zone, Date.now())));
}
