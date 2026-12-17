import { db } from "@/server/db";
import { declineDecisionRoute } from "@/server/opportunity-declines";
import { sessionUser } from "@/server/session-user";

/** Issue #593: the team records Reason accepted or Guarantee ended on a declined matched opportunity (`{ decision }`), from the Flags page or the player's page. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return declineDecisionRoute(request, { database: await db() }, await sessionUser(request), (await params).id);
}
