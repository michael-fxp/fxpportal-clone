import { flowDeps } from "@/server/payment-flow-runtime";
import { parentSessionUser } from "@/server/session-user";
import { parentInvoicePdf } from "@/server/parent-view";

/** Issue #270: a parent opens one of their linked child's issued invoice PDFs. An unlinked child or another plan's payment id answers 404. */
export async function GET(request: Request, { params }: { params: Promise<{ childId: string; paymentId: string }> }) {
  const { childId, paymentId } = await params;
  return parentInvoicePdf(request, await flowDeps(request.url), await parentSessionUser(request), childId, paymentId);
}
