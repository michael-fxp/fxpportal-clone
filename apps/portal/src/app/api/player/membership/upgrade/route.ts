import { membershipUpgradeRoute } from "@/server/membership";
import { flowDeps } from "@/server/payment-flow-runtime";
import { playerApi } from "@/server/portal-context";

/** Issue #233: a paid One Window member asks to upgrade to Two Window (one request per plan). The plan is the session's, never the body's. */
export async function POST(request: Request) {
  const deps = await flowDeps(request.url);
  return playerApi(request, async user => membershipUpgradeRoute(request, { database: deps.database }, user));
}
