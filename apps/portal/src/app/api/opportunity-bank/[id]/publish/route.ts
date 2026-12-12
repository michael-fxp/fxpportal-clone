import { alertNewOpportunity } from "@/server/opportunity-responses";
import { bankPublishRoute } from "@/server/opportunity-bank";
import { flowDeps } from "@/server/payment-flow-runtime";
import { sessionUser } from "@/server/session-user";

/**
 * Issue #482: "Publish to players" on one Opportunity Bank row (`opportunities.manage`, gated in the server module). It makes a normal Opportunities log row (pay never
 * copied) and, when it is open, alerts the live players it fits after the response (`waitUntil`), as opening a manual row does (issue #267).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const deps = await flowDeps(request.url);
  return bankPublishRoute(request, {
    database: deps.database,
    onOpened: async id => {
      const work = alertNewOpportunity(deps, id).catch(() => console.error(JSON.stringify({ event: "opportunity_alert_unhandled" })));
      if (deps.defer) deps.defer(work); else await work;
    },
  }, await sessionUser(request), (await params).id);
}
