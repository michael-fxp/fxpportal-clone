import { alertNewOpportunity } from "@/server/opportunity-responses";
import { staffPartnerOpportunitiesRoute } from "@/server/partner-opportunities";
import { flowDeps } from "@/server/payment-flow-runtime";
import { sessionUser } from "@/server/session-user";

/**
 * Issue #268, slice C: Publish or Decline one partner submission (`opportunities.manage`). Publish makes an open Opportunities log row and, as opening a staff row
 * does (issue #267), alerts the live players it fits after the response (`waitUntil`).
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const deps = await flowDeps(request.url);
  return staffPartnerOpportunitiesRoute(request, {
    database: deps.database,
    onOpened: async id => {
      const work = alertNewOpportunity(deps, id).catch(() => console.error(JSON.stringify({ event: "opportunity_alert_unhandled" })));
      if (deps.defer) deps.defer(work); else await work;
    },
  }, await sessionUser(request), (await params).id);
}
