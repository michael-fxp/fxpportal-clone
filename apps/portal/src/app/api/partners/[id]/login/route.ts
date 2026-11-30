import { db } from "@/server/db";
import { partnerLoginRoute } from "@/server/partners";
import { sessionUser } from "@/server/payment-flow-runtime";
import { playerInviteDeps } from "@/server/player-invite-runtime";

/** A partner's portal login (issue #268), admins only: POST `{ action: "invite", name, email }` makes it and emails its link; `{ action: "resend" }` sends a new link. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const database = await db();
  return partnerLoginRoute(request, { database }, await sessionUser(request), (await params).id, () => playerInviteDeps(database, request.url));
}
