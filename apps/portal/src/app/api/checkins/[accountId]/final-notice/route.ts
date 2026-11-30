import { getAuth } from "@/server/auth";
import { flowDeps } from "@/server/payment-flow-runtime";
import { staffCheckinRoute } from "@/server/checkins";

type Context = { params: Promise<{ accountId: string }> };
const run = async (request: Request, { params }: Context) => {
  const current = await (await getAuth()).api.getSession({ headers: request.headers });
  return staffCheckinRoute(request, await flowDeps(request.url), current?.user, (await params).accountId, "final-notice");
};

/** Issue #265: staff (`checkins.manage`) send a flagged player's final notice: an in-app notice and an email through the mail guard. No automatic program end. */
export const POST = run;
