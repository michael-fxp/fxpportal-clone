import { changePlan } from "@/server/plan-change";
import { flowDeps } from "@/server/payment-flow-runtime";
import { sessionUser } from "@/server/session-user";

/** Issue #337, PR D: a closer (their own plan) or an admin changes the program, payment option and amounts before payment; a new letter version and email 27 follow. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return changePlan(request, await flowDeps(request.url), await sessionUser(request), (await params).id);
}
