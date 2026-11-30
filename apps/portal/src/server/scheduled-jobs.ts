import { runOnboardByJobs, runPaymentJobs } from "./payment-flow-jobs";
import type { FlowDeps } from "./payment-flow";
import { runMessageEmails } from "./messages";
import { runOpportunityJobs } from "./opportunity-responses";
import { runStageJobs } from "./player-stage";
import { runCheckinJobs } from "./checkins";

const failed = (event: string) => () => { console.error(JSON.stringify({ event })); return null; };

/**
 * Every job of the 15-minute cron (/api/payment-flow/cron), in order: the payment jobs (plan 0108; a failure there fails the run), then, each on its own so a failure never
 * fails the others, the "new message" emails (#266), the onboard-by jobs (#276) and, issue #267, the opportunity response reminders and "No response" logs and, issue #273,
 * the 30-day stage revert and, issue #265, the check-ins (new cycles, misses and their one reminder). Counts only.
 */
export async function runScheduledJobs(deps: FlowDeps) {
  const counts = await runPaymentJobs(deps);
  const messages = await runMessageEmails(deps).catch(() => { console.error(JSON.stringify({ event: "message_emails_failed" })); return { messageEmails: 0 }; });
  const onboard = await runOnboardByJobs(deps).catch(failed("onboard_jobs_failed"));
  const opportunities = await runOpportunityJobs(deps).catch(failed("opportunity_jobs_failed"));
  const stages = await runStageJobs(deps).catch(failed("stage_jobs_failed"));
  const checkins = await runCheckinJobs(deps).catch(failed("checkin_jobs_failed"));
  return { ...counts, ...messages, ...onboard, ...opportunities, ...stages, ...checkins };
}
