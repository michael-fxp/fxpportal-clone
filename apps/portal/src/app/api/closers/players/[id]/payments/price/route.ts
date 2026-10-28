import { editPrice } from "@/server/payments";
import { paymentsDeps } from "@/server/payments-runtime";

/** Correct the total program price before the decision, with a reason (admin only). */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return editPrice(request, await paymentsDeps(), id);
}
