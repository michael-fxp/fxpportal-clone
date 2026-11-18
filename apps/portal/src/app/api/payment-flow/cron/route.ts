import { cronAuthorized } from "@/server/player-sync";
import { runPaymentJobs } from "@/server/payment-flow-jobs";
import { flowDeps } from "@/server/payment-flow-runtime";

const NO_STORE = { "cache-control": "no-store" };

/**
 * The new payment flow's scheduled jobs (plan 0108, phase 3): reminders, flags and the overdue flag. Called every 15 minutes in production by the ghl-contact-sync Worker through its
 * service binding, with the shared secret in `x-fxp-cron` (as /api/players/sync/cron). Staging has no schedule: only a manual call reaches it. Every send is claimed in
 * `scheduled_sends` first, so a repeated or concurrent call sends nothing twice. The answer has counts only.
 */
export async function POST(request: Request) {
  if (!(await cronAuthorized(request))) return Response.json({ error: "Unauthorized." }, { status: 401, headers: NO_STORE });
  try {
    const counts = await runPaymentJobs(await flowDeps());
    return Response.json({ status: "done", ...counts }, { headers: NO_STORE });
  } catch {
    console.error(JSON.stringify({ event: "payment_jobs_unhandled" }));
    return Response.json({ status: "failed", error: "The payment jobs could not be run." }, { status: 500, headers: NO_STORE });
  }
}
