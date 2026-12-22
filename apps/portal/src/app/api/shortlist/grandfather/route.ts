import { cronAuthorized } from "@/server/player-sync";
import { flowDeps } from "@/server/payment-flow-runtime";
import { runShortlistGrandfather } from "@/server/shortlist-form";

const NO_STORE = { "cache-control": "no-store" };
/** At most this many batches per call (25 contacts each). */
const MAX_BATCHES = 20;

/**
 * Issue #702: the grandfathering on demand (staging and local have no schedule). The same secret as the 15-minute cron (`x-fxp-cron`), which also runs one batch per call.
 * Runs batches until the done marker is written or `MAX_BATCHES`; only while `shortlist_v1` is on. The answer has counts only.
 */
export async function POST(request: Request) {
  if (!(await cronAuthorized(request))) return Response.json({ error: "Unauthorized." }, { status: 401, headers: NO_STORE });
  try {
    const deps = await flowDeps(), total = { shortlistGrandfatherChecked: 0, shortlistGrandfathered: 0, shortlistGrandfatherDone: false, batches: 0 };
    while (total.batches < MAX_BATCHES && !total.shortlistGrandfatherDone) {
      const run = await runShortlistGrandfather(deps);
      total.batches += 1; total.shortlistGrandfatherChecked += run.shortlistGrandfatherChecked; total.shortlistGrandfathered += run.shortlistGrandfathered; total.shortlistGrandfatherDone = run.shortlistGrandfatherDone;
      if (!run.shortlistGrandfatherChecked && !run.shortlistGrandfatherDone) break;
    }
    return Response.json({ status: "done", ...total }, { headers: NO_STORE });
  } catch {
    console.error(JSON.stringify({ event: "shortlist_grandfather_unhandled" }));
    return Response.json({ status: "failed", error: "The grandfathering could not be run." }, { status: 500, headers: NO_STORE });
  }
}
