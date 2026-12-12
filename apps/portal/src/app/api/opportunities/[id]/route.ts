import { opportunityRoute } from "@/server/journey-admin";
import { flowDeps } from "@/server/payment-flow-runtime";
import { sessionUser } from "@/server/session-user";
import { alertNewOpportunity } from "@/server/opportunity-responses";

/**
 * One Opportunities log row (issue #179), admins only: PATCH the fields, or `{ archived }`. There is no delete.
 * Issue #267: opening a row (`{ status: "open" }`) alerts the live players it fits, after the response (`waitUntil`).
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const deps = await flowDeps(request.url);
  return opportunityRoute(request, {
    database: deps.database,
    onOpened: async id => {
      const work = alertNewOpportunity(deps, id).catch(() => console.error(JSON.stringify({ event: "opportunity_alert_unhandled" })));
      if (deps.defer) deps.defer(work); else await work;
    },
  }, await sessionUser(request), (await params).id);
}
