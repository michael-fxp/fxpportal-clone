import { approvePaymentSchedule } from "@/server/payments";
import { paymentsDeps } from "@/server/payments-runtime";

/** Admin only: approve the newest proposed schedule revision. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return approvePaymentSchedule(request, await paymentsDeps(), (await params).id);
}
