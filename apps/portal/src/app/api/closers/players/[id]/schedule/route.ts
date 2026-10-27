import { proposeSchedule } from "@/server/payments";
import { paymentsDeps } from "@/server/payments-runtime";

/** Propose a Custom installment schedule (a new revision that counts once an admin approves it). */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return proposeSchedule(request, await paymentsDeps(), (await params).id);
}
