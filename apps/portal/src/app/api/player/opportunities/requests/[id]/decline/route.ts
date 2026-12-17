import { playerApi } from "@/server/portal-context";
import { flowDeps } from "@/server/payment-flow-runtime";
import { playerDeclineRoute } from "@/server/opportunity-declines";
import { readOnlyRefusal } from "@/server/migrated-access";

/**
 * Issue #593 (spec 7.2): the player declines a matched opportunity (`{ action: "tell_us_why", reason, note }` or `{ action: "decline_anyway" }`). The account is the session's, never the
 * body's; for a guardian (issue #605) it is the child they act for, and the decline records the guardian as the one who declined. An open opportunity has no decline step: the server refuses it (409).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const deps = await flowDeps(request.url);
  return playerApi(request, async user => await readOnlyRefusal(deps.database, user?.id) ?? playerDeclineRoute(request, deps, user, (await params).id));
}
