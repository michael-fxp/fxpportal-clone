import { paymentTaskAction } from "@/server/payment-tasks";
import { flowDeps } from "@/server/payment-flow-runtime";
import { sessionUser } from "@/server/session-user";

/** Issue #344: a funds reviewer works a payment task (Request balance, the EUR amount of a convert task); the funds approver overrides, refunds or keeps as credit. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return paymentTaskAction(request, await flowDeps(request.url), await sessionUser(request), (await params).id);
}
