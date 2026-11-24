import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { requestStatusRoute } from "@/server/opportunity-requests";

/** Issue #231: an admin sets an opportunity request's status (`{ status }`: sent_to_club, not_a_fit or closed) on the Opportunities log or the player record. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const current = await (await getAuth()).api.getSession({ headers: request.headers });
  return requestStatusRoute(request, { database: await db() }, current?.user, (await params).id);
}
