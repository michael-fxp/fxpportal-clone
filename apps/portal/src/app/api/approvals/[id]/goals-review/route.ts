import { clearGoalsReview } from "@/server/goals-review";
import { flowDeps } from "@/server/payment-flow-runtime";
import { sessionUser } from "@/server/session-user";

/** Issue #200: "Mark as reviewed" on a plan whose letter opening has an "Other" struggle (Jaden's review), for admins. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return clearGoalsReview(request, await flowDeps(request.url), await sessionUser(request), (await params).id);
}
