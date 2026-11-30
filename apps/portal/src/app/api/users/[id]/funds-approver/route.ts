import { db } from "@/server/db";
import { setFundsApprover } from "@/server/payment-flow";
import { sessionUser } from "@/server/payment-flow-runtime";

/** Issue #344: the funds approver grants or removes the funds approver permission of another funds reviewer. */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return setFundsApprover(request, await db(), await sessionUser(request), (await params).id);
}
