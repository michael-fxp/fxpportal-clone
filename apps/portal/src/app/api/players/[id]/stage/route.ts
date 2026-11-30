import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { stageRoute } from "@/server/player-stage";

/** Issue #229: an admin sets the player's status stage (`{ stage: 1..5 }`) on /players/<contact id>. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const current = await (await getAuth()).api.getSession({ headers: request.headers });
  return stageRoute(request, { database: await db() }, current?.user, (await params).id);
}
