import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { requestPauseRoute } from "@/server/opportunity-requests";

/** Issue #231: an admin pauses or unpauses a player's opportunity requests (`{ paused, reason }`) on /players/<contact id>. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const current = await (await getAuth()).api.getSession({ headers: request.headers });
  return requestPauseRoute(request, { database: await db() }, current?.user, (await params).id);
}
