import { letterFile } from "@/server/payment-flow";
import { flowDeps, sessionUser } from "@/server/payment-flow-runtime";

/** Issue #225: the stored Acceptance Letter PDF of a registration, for an admin or the closer who onboarded the player. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return letterFile(request, await flowDeps(request.url), await sessionUser(request), id);
}
