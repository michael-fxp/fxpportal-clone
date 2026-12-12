import { letterFile } from "@/server/payment-flow";
import { flowDeps } from "@/server/payment-flow-runtime";
import { sessionUser } from "@/server/session-user";

/** Issue #225: the stored Acceptance Letter PDF of a registration, for an admin or the closer who onboarded the player. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return letterFile(request, await flowDeps(request.url), await sessionUser(request), id);
}
