import { runOnboardByJobs, runPaymentJobs } from "./payment-flow-jobs";
import type { FlowDeps } from "./payment-flow";
import { runMessageEmails } from "./messages";
import { runSupportNudges } from "./support-messaging";
import { runOpportunityJobs } from "./opportunity-responses";
import { raiseMissingDeclineFlags } from "./opportunity-declines";
import { runStageJobs } from "./player-stage";
import { runCheckinJobs } from "./checkins";
import { runAirwallexJobs } from "./airwallex-deposits";
import { runVideoGhlWrites } from "./video-ghl-writes";
import { runShortlistGrandfather } from "./shortlist-form";
import { sweepPlayerPhotos } from "./player-photo";

const failed = (event: string) => () => { console.error(JSON.stringify({ event })); return null; };

/**
 * Every job of the 15-minute cron (/api/payment-flow/cron), in order: the payment jobs (plan 0108; a failure there fails the run), then, each on its own so a failure never
 * fails the others, the "new message" emails (#266), the team's nudge for a player message nobody answered (#438, behind `support_messaging`), the onboard-by jobs (#276) and, issue #267, the opportunity response reminders and "No response" logs, issue #593, the flags of declines that lack one, and, issue #273,
 * the 30-day stage revert and, issue #265, the check-ins (new cycles, misses and their one reminder) and, issue #344, the Airwallex deposits not finished (read, matched,
 * converted or recorded; a conversion not settled in 24 hours becomes a convert task) and, issue #696, the GHL jobs of Assign (tags, contact type and Owner) that are due, and, issue #702,
 * the Shortlist form's grandfathering, several batches within its query budget (`GRANDFATHER_CRON`; only while `shortlist_v1` is on, until its done marker) and, issue #906, the profile photo files nothing points to any more. Counts only.
 */
export async function runScheduledJobs(deps: FlowDeps) {
  const counts = await runPaymentJobs(deps);
  const messages = await runMessageEmails(deps).catch(() => { console.error(JSON.stringify({ event: "message_emails_failed" })); return { messageEmails: 0 }; });
  const nudges = await runSupportNudges(deps).catch(() => { console.error(JSON.stringify({ event: "support_nudges_failed" })); return { supportNudges: 0 }; });
  const onboard = await runOnboardByJobs(deps).catch(failed("onboard_jobs_failed"));
  const opportunities = await runOpportunityJobs(deps).catch(failed("opportunity_jobs_failed"));
  const declineFlags = await raiseMissingDeclineFlags(deps).catch(failed("decline_flags_failed"));
  const stages = await runStageJobs(deps).catch(failed("stage_jobs_failed"));
  const checkins = await runCheckinJobs(deps).catch(failed("checkin_jobs_failed"));
  const airwallex = await runAirwallexJobs(deps).catch(failed("airwallex_jobs_failed"));
  const videoGhlWrites = await runVideoGhlWrites(deps).catch(() => { console.error(JSON.stringify({ event: "video_ghl_jobs_failed" })); return 0; });
  const grandfather = await runShortlistGrandfather(deps).catch(failed("shortlist_grandfather_failed"));
  const photos = await sweepPlayerPhotos(deps).catch(failed("player_photo_sweep_failed"));
  return { ...counts, ...messages, ...nudges, ...onboard, ...opportunities, ...declineFlags, ...stages, ...checkins, ...airwallex, videoGhlWrites, ...grandfather, ...photos };
}
