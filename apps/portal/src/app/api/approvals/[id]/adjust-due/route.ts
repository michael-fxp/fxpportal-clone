import { adjustAmountDue } from "@/server/plan-change";
import { flowDeps } from "@/server/payment-flow-runtime";
import { sessionUser } from "@/server/session-user";

/** Issue #344: the funds approver changes the amount due by up to the tolerance before payment, with a reason; a new letter version and email 27 follow. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return adjustAmountDue(request, await flowDeps(request.url), await sessionUser(request), (await params).id);
}
