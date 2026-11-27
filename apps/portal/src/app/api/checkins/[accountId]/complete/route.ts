import { getAuth } from "@/server/auth";
import { flowDeps } from "@/server/payment-flow-runtime";
import { staffCheckinRoute } from "@/server/checkins";

type Context = { params: Promise<{ accountId: string }> };
const run = async (request: Request, { params }: Context) => {
  const current = await (await getAuth()).api.getSession({ headers: request.headers });
  return staffCheckinRoute(request, await flowDeps(request.url), current?.user, (await params).accountId, "complete");
};

/** Issue #265: staff (`checkins.manage`) mark the player complete from the Check-ins list (the Players `complete` transition), logged with the actor and time. */
export const POST = run;
