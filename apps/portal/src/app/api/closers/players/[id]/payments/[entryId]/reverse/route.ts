import { reversePayment } from "@/server/payments";
import { paymentsDeps } from "@/server/payments-runtime";

/** Undo a payment with a reason: a closer their own unverified one, an admin any. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string; entryId: string }> }) {
  const { id, entryId } = await params;
  return reversePayment(request, await paymentsDeps(), id, entryId);
}
