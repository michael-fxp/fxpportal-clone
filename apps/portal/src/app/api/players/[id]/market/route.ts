import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { marketRoute } from "@/server/market";

/** Issue #230: an admin changes the player's Market (markets, club feedback, extra clips reviewed) on /players/<contact id>. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const current = await (await getAuth()).api.getSession({ headers: request.headers });
  return marketRoute(request, { database: await db() }, current?.user, (await params).id);
}
