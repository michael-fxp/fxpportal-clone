import { cronAuthorized } from "@/server/player-sync";
import { runOnboardByJobs, runPaymentJobs } from "@/server/payment-flow-jobs";
import { flowDeps } from "@/server/payment-flow-runtime";
import { runMessageEmails } from "@/server/messages";

const NO_STORE = { "cache-control": "no-store" };

/**
 * The new payment flow's scheduled jobs (plan 0108, phase 3): reminders, flags and the overdue flag. Called every 15 minutes in production by the ghl-contact-sync Worker through its
 * service binding, with the shared secret in `x-fxp-cron` (as /api/players/sync/cron). Staging has no schedule: only a manual call reaches it. Every send is claimed in
 * `scheduled_sends` first, so a repeated or concurrent call sends nothing twice. The answer has counts only.
 * Issue #266: the same run sends the "new message" emails (a staff message unread after 15 minutes, at most one an hour per thread); a failure there never fails the payment jobs.
 * Issue #276: then the onboard-by jobs (`runOnboardByJobs`); a failure there never fails the payment jobs either.
 */
export async function POST(request: Request) {
  if (!(await cronAuthorized(request))) return Response.json({ error: "Unauthorized." }, { status: 401, headers: NO_STORE });
  try {
    const deps = await flowDeps();
    const counts = await runPaymentJobs(deps);
    const messages = await runMessageEmails(deps).catch(() => { console.error(JSON.stringify({ event: "message_emails_failed" })); return { messageEmails: 0 }; });
    // Issue #276: the onboard-by reminders and the onboarding lock's events and staff alert, after the payment jobs.
    const onboard = await runOnboardByJobs(deps).catch(() => { console.error(JSON.stringify({ event: "onboard_jobs_failed" })); return null; });
    return Response.json({ status: "done", ...counts, ...messages, ...onboard }, { headers: NO_STORE });
  } catch {
    console.error(JSON.stringify({ event: "payment_jobs_unhandled" }));
    return Response.json({ status: "failed", error: "The payment jobs could not be run." }, { status: 500, headers: NO_STORE });
  }
}
