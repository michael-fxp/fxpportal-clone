import { evidenceExport } from "@/server/payment-flow";
import { flowDeps, sessionUser } from "@/server/payment-flow-runtime";

/** The player's evidence log as a CSV or JSON download, for a funds reviewer (plan 0108, item 18). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return evidenceExport(request, await flowDeps(request.url), await sessionUser(request), (await params).id);
}
