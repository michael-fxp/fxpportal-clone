import { invoicePdfFile } from "@/server/invoices";
import { flowDeps } from "@/server/payment-flow-runtime";
import { sessionUser } from "@/server/session-user";

/** A stored Confirmed Payment Invoice PDF, for a funds reviewer (issue #176). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string; paymentId: string }> }) {
  const { id, paymentId } = await params;
  return invoicePdfFile(request, await flowDeps(request.url), await sessionUser(request), id, paymentId);
}
