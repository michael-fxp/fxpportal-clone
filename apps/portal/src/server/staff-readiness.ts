import { can } from "@/lib/permissions";
import type { PermissionUser } from "@/lib/permissions";
import { readinessScore } from "@/lib/readiness";
import type { Readiness } from "@/lib/readiness";
import { cvSummary } from "./cv";
import type { GhlConfig } from "./ghl";
import { storedProfile } from "./ghl-copy";
import { isPortalOnly, ownContactId, portalProfile } from "./own-contact";
import { playerFlowRecord } from "./payment-flow";
import { accountForContact, readLiveState } from "./player-stage";
import { playerTasks } from "./player-tasks";
import { readinessPlan } from "./readiness";
import { tooFewClipsAt } from "./too-few-clips";
import { videoSummary } from "./videos";

/**
 * Issue #250: the player's Window ready score on the staff pages (admin Player Detail and `/approvals/[id]`). Read only: it never calls `claimLive` or any other write, so a
 * staff view never stores `profile_live_at` or claims the player's "You are live" screen. The score is `readinessScore` on the same input as the player's Home (the newest
 * registration's tasks, the CV and video statuses of the contact, the profile's highlight video link), so staff and player see the same number. Onboard-by comes from
 * `readinessPlan`; the live time from `payment_plan_extras.profile_live_at`. Admins and the closer who onboarded the player only. An old-flow player, or one whose steps are
 * not open yet (no score on the player's Home either), has none. Logs carry an event name only.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));

export type StaffReadiness = { readiness: Readiness; /** "Fri 27 Nov", or "" when unknown. */ onboardBy: string; /** ISO time the profile went live, or null. */ liveAt: string | null };
export type StaffViewer = PermissionUser & { id: string; status: string; mustChangePassword?: boolean | null };

/** The approvals detail rule: an active admin past the default password sees every player; a closer only the players they onboarded (`submitted_by_user_id`). */
export function canSeeReadiness(user: StaffViewer | null | undefined, onboardedBy: string | null): boolean {
  if (!user || user.status !== "active" || user.mustChangePassword) return false;
  if (can(user, "registrations.all")) return true;
  return can(user, "registrations.own") && !!onboardedBy && onboardedBy === user.id;
}

/** The highlight video link of the player's profile, as the player's Home reads it (the portal-only profile, else the D1 contact copy). D1 only: no copy counts as none. */
export async function profileHasVideo(database: D1Database, contactId: string): Promise<boolean> {
  if (isPortalOnly(contactId)) return !!(await portalProfile(database, contactId))?.player.videoUrl;
  if (!(await database.prepare("SELECT 1 FROM ghl_fields LIMIT 1").first())) return false;
  const stored = await storedProfile({ token: "", locationId: "", contactType: "", readOnly: true } satisfies GhlConfig, database, contactId);
  return !!stored?.player.videoUrl;
}

/**
 * The player account's score from the same input as the player's Home (`playerWizardInput` builds it from these same reads). `contactId` and `ghlVideo` are given when the
 * caller already has them (Player Detail); otherwise the account's contact and its stored profile are read. Null without open new-flow steps.
 * Issue #819: footage that waits for funds reads as not sent, and so does the "not enough clips yet" mark (issue #822).
 */
export async function accountReadiness(database: D1Database, accountId: string, known: { contactId?: string | null; ghlVideo?: boolean } = {}): Promise<Readiness | null> {
  const tasks = await playerTasks(database, accountId);
  if (!tasks) return null;
  const contactId = known.contactId ?? await ownContactId(database, accountId);
  const [cv, video, ghlVideo, fewClipsAt] = contactId
    ? await Promise.all([cvSummary(database, contactId), videoSummary(database, contactId, { staff: true }), known.ghlVideo ?? profileHasVideo(database, contactId).catch(() => false), tooFewClipsAt(database, contactId, { staff: true })])
    : [null, null, false, null];
  return readinessScore({ onboarding: null, cv: cv?.status ?? null, ...(cv?.revisionBy ? { cvRevisionBy: cv.revisionBy } : {}), video: video?.status ?? null, ...(video?.doneBefore ? { videoDoneBefore: true } : {}), ...(fewClipsAt ? { tooFewClips: true } : {}), ghlVideo, tasks });
}

/** The score with the onboard-by date and the live time. Null when the account has no score. */
async function withPlan(database: D1Database, accountId: string, known: { contactId?: string | null; ghlVideo?: boolean }): Promise<StaffReadiness | null> {
  const readiness = await accountReadiness(database, accountId, known);
  if (!readiness) return null;
  const [plan, live] = await Promise.all([readinessPlan(database, accountId), readLiveState(database, accountId)]);
  return { readiness, onboardBy: plan?.onboardBy ?? "", liveAt: live.newFlow ? live.liveAt : null };
}

type Registration = { id: string; player_account_id: string | null; submitted_by_user_id: string | null; flow_version: number };

/**
 * `/approvals/[id]`: the readiness of the registration's player, only when this registration is the player account's newest (the one the player's Home scores) and new flow.
 * Null for another closer's player, an old-flow registration, or a failed read.
 */
export async function submissionReadiness(database: D1Database, user: StaffViewer | null | undefined, submissionId: string): Promise<StaffReadiness | null> {
  try {
    const row = await database.prepare("SELECT id, player_account_id, submitted_by_user_id, flow_version FROM onboarding_submissions WHERE id = ?").bind(submissionId).first<Registration>();
    if (!row || row.flow_version !== 2 || !row.player_account_id || !canSeeReadiness(user, row.submitted_by_user_id)) return null;
    if ((await playerFlowRecord(database, row.player_account_id))?.submissionId !== row.id) return null;
    return await withPlan(database, row.player_account_id, {});
  } catch { log("staff_readiness_read_failed"); return null; }
}

/**
 * Admin Player Detail: the readiness of the contact's player account, from its newest registration. `ghlVideo` is the page's own profile link, as the player's Home reads it.
 * Null without a portal account, for an old-flow player, without access, or on a failed read.
 */
export async function contactReadiness(database: D1Database, user: StaffViewer | null | undefined, contactId: string, ghlVideo: boolean): Promise<StaffReadiness | null> {
  try {
    const accountId = await accountForContact(database, contactId);
    if (!accountId) return null;
    const newest = await database.prepare("SELECT id, player_account_id, submitted_by_user_id, flow_version FROM onboarding_submissions WHERE player_account_id = ? ORDER BY submitted_at DESC, rowid DESC LIMIT 1")
      .bind(accountId).first<Registration>();
    if (!newest || newest.flow_version !== 2 || !canSeeReadiness(user, newest.submitted_by_user_id)) return null;
    return await withPlan(database, accountId, { contactId, ghlVideo });
  } catch { log("staff_readiness_read_failed"); return null; }
}
