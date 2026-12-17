import { playerInvoicePdf } from "@/server/invoices";
import { flowDeps } from "@/server/payment-flow-runtime";
import { playerApi } from "@/server/portal-context";

/** Issue #233: the signed-in player's own invoice PDF. The plan comes from the session; another player's payment id answers 404. */
export async function GET(request: Request, { params }: { params: Promise<{ paymentId: string }> }) {
  const { paymentId } = await params;
  return playerApi(request, async user => playerInvoicePdf(await flowDeps(request.url), user, paymentId));
}
