import { requestDueDate } from "@/server/payment-flow";
import { flowDeps } from "@/server/payment-flow-runtime";
import { sessionUser } from "@/server/session-user";

/** Issue #186: "Need a different date?": the player asks to move the second payment date. A funds reviewer approves or declines it at /approvals/[id]. */
export async function POST(request: Request) {
  return requestDueDate(request, await flowDeps(request.url), await sessionUser(request));
}
