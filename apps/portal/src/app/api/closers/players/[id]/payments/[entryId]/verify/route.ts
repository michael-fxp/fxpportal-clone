import { verifyPayment } from "@/server/payments";
import { paymentsDeps } from "@/server/payments-runtime";

/** Admin only: confirm one reported payment. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string; entryId: string }> }) {
  const { id, entryId } = await params;
  return verifyPayment(request, await paymentsDeps(), id, entryId);
}
