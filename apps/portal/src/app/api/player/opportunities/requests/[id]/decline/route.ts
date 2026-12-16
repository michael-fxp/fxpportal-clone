import { getAuth } from "@/server/auth";
import { flowDeps } from "@/server/payment-flow-runtime";
import { playerDeclineRoute } from "@/server/opportunity-declines";
import { readOnlyRefusal } from "@/server/migrated-access";

/**
 * Issue #593 (spec 7.2): the player declines a matched opportunity (`{ action: "tell_us_why", reason, note }` or `{ action: "decline_anyway" }`). The account is the session's, never the
 * body's. An open opportunity has no decline step: the server refuses it (409).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const current = await (await getAuth()).api.getSession({ headers: request.headers }), deps = await flowDeps(request.url);
  return await readOnlyRefusal(deps.database, current?.user.id)
    ?? playerDeclineRoute(request, deps, current?.user as { id: string; role: string; status: string } | undefined, (await params).id);
}
