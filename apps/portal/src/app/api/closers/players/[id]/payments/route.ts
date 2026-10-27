import { addPayment, listPayments } from "@/server/payments";
import { paymentsDeps } from "@/server/payments-runtime";

type Context = { params: Promise<{ id: string }> };
/** The ledger summary, history, schedule and what the viewer may do. A closer can only open their own player. */
export async function GET(request: Request, { params }: Context) {
  return listPayments(request, await paymentsDeps(), (await params).id);
}
/** Report a payment (unverified until an admin verifies it). */
export async function POST(request: Request, { params }: Context) {
  return addPayment(request, await paymentsDeps(), (await params).id);
}
