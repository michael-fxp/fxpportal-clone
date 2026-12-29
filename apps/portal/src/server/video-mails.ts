import { playerDate } from "@/lib/dates";
import { todayIn } from "@/lib/payment-plan";
import { MAX_REVISIONS, footageSeconds, wholeSeconds } from "@/lib/video";
import type { VideoClip } from "@/lib/video";
import { footageReceivedMail, videoReadyMail } from "@/lib/video-mail";
import { recipients, sendOnce } from "./mail-once";
import { deliverPlayerMail, playerAccountsOfContact } from "./player-event-mail";
import { contactNotFullyPaid } from "./plan-paid";
import type { PlayerMailDeps } from "./player-event-mail";

/**
 * Issue #337 (PRD "Email redesign (Black Card)", PR C): emails 21 and 22, each through the once-per-event claim (server/mail-once.ts). Both run after their move's batch and never
 * throw: a mail problem never undoes or fails the move. Only moves made after the release send (no backfill: nothing reads older moves).
 */
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";
const nowOf = (deps: PlayerMailDeps) => (deps.now ?? Date.now)();

/** The footage total when the portal has every clip's length, else null (the email then leaves the row out). Counted as the form counts it, so a full video adds its timestamps only. */
export function totalFootageSeconds(clips: readonly VideoClip[]): number | null {
  return !clips.length || clips.some(clip => !clip.durationSeconds) ? null : wholeSeconds(footageSeconds(clips));
}

/**
 * Email 21, footage received, after one `submitPlayerVideo` call (one submission, not one per file). At most one per player (contact) a day: the event is the contact and the
 * calendar day in the business time zone (Senior Developer decision 8), so a second submission that day sends nothing. The guard re-checks that the video is still there, so a
 * submission withdrawn before the send gets nothing. Goes to the submitting player's login. Answers how many were claimed.
 */
export async function footageReceivedMails(database: D1Database, deps: PlayerMailDeps | undefined, input: { contactId: string; accountId: string; videoId: string; clips: readonly VideoClip[] }): Promise<number> {
  if (!deps) return 0;
  try {
    const now = nowOf(deps), day = todayIn(deps.zone, now), at = new Date(now).toISOString();
    const account = await database.prepare("SELECT email, name FROM account WHERE id = ? AND role = 'player'").bind(input.accountId).first<{ email: string; name: string }>();
    if (!account) return 0;
    const mail = (to: string) => footageReceivedMail({ to, firstName: firstName(account.name), clips: input.clips.length, totalSeconds: totalFootageSeconds(input.clips), sentOn: playerDate(day), baseUrl: deps.baseUrl });
    return await sendOnce(database, { email: "21", event: `${input.contactId}:${day}`, targets: recipients([{ audience: "player", to: account.email }]), at,
      guard: { sql: "EXISTS (SELECT 1 FROM player_videos WHERE id = ? AND ghl_contact_id = ?)", binds: [input.videoId, input.contactId] },
      deliver: target => deliverPlayerMail(database, deps, mail(target.to), "footage_received") });
  } catch { console.error(JSON.stringify({ event: "footage_received_mail_failed" })); return 0; }
}

/**
 * Email 22, highlight video ready, when the admin's final check passed the video to Player review: on every pass (Senior Developer decision 5), keyed by that move's event. The
 * guard re-checks that the video is still in Player review from this pass (`review_sent_at`), so a video that left it before the send gets nothing. `revisionCount` is the
 * video's count at the pass: the email says how many of today's 3 change requests are left.
 */
export async function videoReadyMails(database: D1Database, deps: PlayerMailDeps | undefined, input: { videoId: string; eventId: string; contactId: string; revisionCount: number; passedAt: string }): Promise<number> {
  if (!deps) return 0;
  try {
    const accounts = await playerAccountsOfContact(database, input.contactId), at = new Date(nowOf(deps)).toISOString();
    // Issue #598 (spec 4.7): a plan not fully paid gets the "fully paid" line, in all three variants.
    const notFullyPaid = await contactNotFullyPaid(database, input.contactId);
    const names = new Map(accounts.map(account => [account.email.trim().toLowerCase(), account.name]));
    return await sendOnce(database, { email: "22", event: input.eventId, targets: recipients(accounts.map(account => ({ audience: "player" as const, to: account.email }))), at,
      guard: { sql: "EXISTS (SELECT 1 FROM player_videos WHERE id = ? AND status = 'player_review' AND review_sent_at = ?)", binds: [input.videoId, input.passedAt] },
      deliver: target => deliverPlayerMail(database, deps, videoReadyMail({ to: target.to, firstName: firstName(names.get(target.to.trim().toLowerCase()) ?? ""), revisionsLeft: MAX_REVISIONS - input.revisionCount, baseUrl: deps.baseUrl, notFullyPaid }), "video_ready") });
  } catch { console.error(JSON.stringify({ event: "video_ready_mail_failed" })); return 0; }
}
