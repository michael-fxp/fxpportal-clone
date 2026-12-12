import { flowDeps } from "@/server/payment-flow-runtime";
import { parentSessionUser } from "@/server/session-user";
import { parentLetterFile } from "@/server/parent-view";

/** Issue #270: a parent opens their linked child's stored Acceptance Letter PDF. A child not linked to this parent answers 404. */
export async function GET(request: Request, { params }: { params: Promise<{ childId: string }> }) {
  const { childId } = await params;
  return parentLetterFile(request, await flowDeps(request.url), await parentSessionUser(request), childId);
}
