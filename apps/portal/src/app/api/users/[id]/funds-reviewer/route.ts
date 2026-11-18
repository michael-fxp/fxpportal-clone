import { db } from "@/server/db";
import { setFundsReviewer } from "@/server/payment-flow";
import { sessionUser } from "@/server/payment-flow-runtime";

/** An admin grants or removes the funds reviewer permission (plan 0108, item 23: Head of Ops and Lore). */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return setFundsReviewer(request, await db(), await sessionUser(request), (await params).id);
}
