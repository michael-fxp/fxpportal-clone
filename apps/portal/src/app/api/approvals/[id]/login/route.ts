import { loginAction } from "@/server/login-link-route";
import { flowDeps } from "@/server/payment-flow-runtime";
import { sessionUser } from "@/server/session-user";

/** Plan 0109, Gap 4: "Resend login link" (player or parent) and "Invite parent" on a new-flow registration, for admins. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return loginAction(request, await flowDeps(request.url), await sessionUser(request), (await params).id);
}
