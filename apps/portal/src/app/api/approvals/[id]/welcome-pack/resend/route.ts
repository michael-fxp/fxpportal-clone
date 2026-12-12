import { flowDeps } from "@/server/payment-flow-runtime";
import { sessionUser } from "@/server/session-user";
import { packResendRoute } from "@/server/welcome-pack-route";

/** Issue #307: "Resend Welcome Pack" to the player or the parent on a new-flow registration, admins only. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return packResendRoute(request, await flowDeps(request.url), await sessionUser(request), (await params).id);
}
