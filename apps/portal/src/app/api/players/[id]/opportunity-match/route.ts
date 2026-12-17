import { flowDeps } from "@/server/payment-flow-runtime";
import { matchRoute } from "@/server/opportunity-matches";
import { sessionUser } from "@/server/session-user";

/** Issue #593: staff match an open opportunity to a player (`{ opportunityId }`) on /players/<contact id>: Matched for you, the 48-hour reply window and the matched email. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return matchRoute(request, await flowDeps(request.url), await sessionUser(request), (await params).id);
}
