import { letterFile } from "@/server/payment-flow";
import { flowDeps } from "@/server/payment-flow-runtime";
import { sessionUser } from "@/server/session-user";

/** Issue #225: the signed-in player's own stored Acceptance Letter PDF (part of their Player Agreement). The plan comes from the session, never from the URL. */
export async function GET(request: Request) {
  return letterFile(request, await flowDeps(request.url), await sessionUser(request), null);
}
