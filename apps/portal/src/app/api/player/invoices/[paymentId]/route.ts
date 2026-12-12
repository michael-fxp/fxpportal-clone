import { playerInvoicePdf } from "@/server/invoices";
import { flowDeps } from "@/server/payment-flow-runtime";
import { sessionUser } from "@/server/session-user";

/** Issue #233: the signed-in player's own invoice PDF. The plan comes from the session; another player's payment id answers 404. */
export async function GET(request: Request, { params }: { params: Promise<{ paymentId: string }> }) {
  const { paymentId } = await params;
  return playerInvoicePdf(await flowDeps(request.url), await sessionUser(request) as { id: string; role: string; status: string } | null, paymentId);
}
