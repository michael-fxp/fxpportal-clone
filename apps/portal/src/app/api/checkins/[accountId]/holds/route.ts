import { getAuth } from "@/server/auth";
import { flowDeps } from "@/server/payment-flow-runtime";
import { staffCheckinRoute } from "@/server/checkins";

type Context = { params: Promise<{ accountId: string }> };
const run = async (request: Request, { params }: Context) => {
  const current = await (await getAuth()).api.getSession({ headers: request.headers });
  return staffCheckinRoute(request, await flowDeps(request.url), current?.user, (await params).accountId, "holds");
};

/** Issue #265: staff (`checkins.manage`) add an agreed hold `{ startsOn, endsOn, reason }` (POST) or end one early `{ holdId }` (PATCH). */
export const POST = run;
export const PATCH = run;
