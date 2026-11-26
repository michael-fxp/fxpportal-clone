import { getAuth } from "@/server/auth";
import { flowDeps } from "@/server/payment-flow-runtime";
import { requestStatusRoute } from "@/server/opportunity-requests";

/**
 * Issue #231: an admin sets an opportunity request's status (`{ status }`: sent_to_club, not_a_fit or closed) on the Opportunities log or the player record.
 * Issue #267: `{ status: "club_responded" }` marks the club's response; the player is notified and emailed (the mail guard applies).
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const current = await (await getAuth()).api.getSession({ headers: request.headers });
  return requestStatusRoute(request, await flowDeps(request.url), current?.user, (await params).id);
}
