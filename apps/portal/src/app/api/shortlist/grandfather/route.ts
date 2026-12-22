import { cronAuthorized } from "@/server/player-sync";
import { flowDeps } from "@/server/payment-flow-runtime";
import { GRANDFATHER_ON_DEMAND, runShortlistGrandfather } from "@/server/shortlist-form";

const NO_STORE = { "cache-control": "no-store" };

/**
 * Issue #702: the grandfathering on demand (staging and local have no schedule). The same secret as the 15-minute cron (`x-fxp-cron`), which runs the same job with smaller
 * bounds. One call runs batches until the done marker is written or its bounds (`GRANDFATHER_ON_DEMAND`) are reached; call again until `shortlistGrandfatherDone` is true.
 * Only while `shortlist_v1` is on. The answer has counts only.
 */
export async function POST(request: Request) {
  if (!(await cronAuthorized(request))) return Response.json({ error: "Unauthorized." }, { status: 401, headers: NO_STORE });
  try {
    const counts = await runShortlistGrandfather({ ...(await flowDeps()), ...GRANDFATHER_ON_DEMAND });
    return Response.json({ status: "done", ...counts }, { headers: NO_STORE });
  } catch {
    console.error(JSON.stringify({ event: "shortlist_grandfather_unhandled" }));
    return Response.json({ status: "failed", error: "The grandfathering could not be run." }, { status: 500, headers: NO_STORE });
  }
}
