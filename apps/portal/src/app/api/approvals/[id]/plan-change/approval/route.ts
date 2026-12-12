import { decidePlanChangeApproval } from "@/server/plan-change";
import { flowDeps } from "@/server/payment-flow-runtime";
import { sessionUser } from "@/server/session-user";

/** Issue #363: the funds approver approves (a new letter version and email 27) or declines (the plan stays, the closer is told) a change from paying in full to a split. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return decidePlanChangeApproval(request, await flowDeps(request.url), await sessionUser(request), (await params).id);
}
