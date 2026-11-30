import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { paymentCheckRoute } from "@/server/shortlist";

/** Issue #297: an admin marks the payment of a player with no price on record as checked (`{ submissionId }`), so the player can be shortlisted. 404 while `shortlist_v1` is off. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const current = await (await getAuth()).api.getSession({ headers: request.headers });
  return paymentCheckRoute(request, { database: await db() }, current?.user, (await params).id);
}
