import { letterFile } from "@/server/payment-flow";
import { flowDeps } from "@/server/payment-flow-runtime";
import { playerApi } from "@/server/portal-context";

/** Issue #225: the signed-in player's own stored Acceptance Letter PDF (part of their Player Agreement). The plan comes from the session, never from the URL. */
export async function GET(request: Request) {
  return playerApi(request, async user => letterFile(request, await flowDeps(request.url), user, null));
}
