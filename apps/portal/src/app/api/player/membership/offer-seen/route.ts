import { flowDeps } from "@/server/payment-flow-runtime";
import { sessionUser } from "@/server/session-user";
import { upgradePopupSeenRoute } from "@/server/upgrade-offers";

/** Issue #363: the Two Window upgrade pop-up was shown, so it is claimed once for the session's own plan. */
export async function POST(request: Request) {
  const deps = await flowDeps(request.url);
  return upgradePopupSeenRoute(request, { database: deps.database }, await sessionUser(request) as { id: string; role: string; status: string } | null);
}
