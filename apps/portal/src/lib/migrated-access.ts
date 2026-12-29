import { CONTACT_TEAM_HREF } from "./shortlist";
import { LAUNCH_SUPPORT } from "./launch";
import { LEVEL_BLOCK_MESSAGE } from "./levels";

/**
 * Issue #502 PR A (epic #500): what a migrated player (imported from GHL, no new-flow registration) needs before Apply, pure and client-safe. The player pages, Home's
 * "To unlock Apply" card, the requests API's 409 and the staff lines share these words.
 * - Decision 3: Apply is locked until the player has an approved CV (`player_cvs.status = 'approved'`, or since issue #876 an `https://` CV link on their GHL contact) and a linked video (a `player_video_youtube.url`, or a GHL highlight
 *   video link in the contact copy, #502 build-note decision 1). Home lists only what is missing, each with a link.
 * - Decision 4: a Paused or Completed membership (`player_contacts.status`) keeps the live tabs read-only: Apply, the CV update request and new footage are refused.
 *   Messages stays open, so the player can ask the team to reactivate. Issue #793: Completed does so for every player, not only a migrated one.
 */
export const MIGRATED_LOCK_REASONS = ["membership_paused", "membership_completed", "level_missing", "cv_missing", "video_missing"] as const;
export type MigratedLockReason = typeof MIGRATED_LOCK_REASONS[number];
/**
 * The reasons Home's "To unlock Apply" card lists (decision 3). `level_missing` (Senior Developer, 9 Dec 2026): a migrated player with no payment plan takes their tier from
 * the GHL level stored in the contact copy (`list_json.level`); without one no opportunity fits, so the card says so and staff set it on Player Detail.
 */
export const UNLOCK_REASONS: readonly MigratedLockReason[] = ["level_missing", "cv_missing", "video_missing"];

export const PLAYER_CV_STEP = "/player/home?step=cv";
export const PLAYER_VIDEO_STEP = "/player/home?step=video";

/** Per reason: the player's title and line, the link and its words, and the staff line (/approvals/<id> and the player record). */
export const MIGRATED_LOCKS: Record<MigratedLockReason, { title: string; message: string; href: string; action: string; staff: string; staffBody: string }> = {
  membership_paused: {
    title: "Membership paused", message: `Your membership is paused. Contact ${LAUNCH_SUPPORT} to resume.`, href: CONTACT_TEAM_HREF, action: "Message the team",
    staff: "Requests locked: membership paused", staffBody: "The player is Paused, so their portal is read-only. Unpause them to open requests again.",
  },
  membership_completed: {
    title: "Membership completed", message: `Your membership is completed. Contact ${LAUNCH_SUPPORT} to renew.`, href: CONTACT_TEAM_HREF, action: "Message the team",
    staff: "Requests locked: membership completed", staffBody: "The player is Completed, so their portal is read-only. Renew them to open requests again.",
  },
  level_missing: {
    title: "Playing level", message: LEVEL_BLOCK_MESSAGE.level_missing, href: CONTACT_TEAM_HREF, action: "Message the team",
    staff: "Requests locked: no playing level", staffBody: "The player has no playing level, so no opportunity fits. Set it with Set level on Players, or Application Playing Level in Edit player.",
  },
  cv_missing: {
    title: "Approved CV", message: "Apply opens once your CV is approved.", href: PLAYER_CV_STEP, action: "Go to your CV",
    staff: "Requests locked: no approved CV", staffBody: "The player has no approved CV and no https:// CV link in GHL. Requests open once a CV is approved or CV Link in Edit player is set.",
  },
  video_missing: {
    title: "Highlight video", message: "Apply opens once your highlight video is linked.", href: PLAYER_VIDEO_STEP, action: "Go to your video",
    staff: "Requests locked: no linked video", staffBody: "The player has no linked highlight video (a YouTube link or a GHL highlight link). Requests open once one is linked.",
  },
};

export const UNLOCK_TITLE = "To unlock Apply";
/** The membership statuses that make the live tabs read-only (decision 4). */
export type ReadOnlyMembership = "paused" | "completed";
export const isReadOnlyMembership = (status: unknown): status is ReadOnlyMembership => status === "paused" || status === "completed";
/** The line the CV update request and new footage answer (409) and Me shows, for a Paused or Completed player. */
export const readOnlyLine = (status: ReadOnlyMembership) => MIGRATED_LOCKS[status === "paused" ? "membership_paused" : "membership_completed"].message;

/** The reasons for a migrated player's facts, in the order the player reads them: the membership first, then what is missing. */
export function migratedLockReasons(facts: { status: string; cvApproved: boolean; videoLinked: boolean; levelKnown?: boolean }): MigratedLockReason[] {
  return [
    ...(facts.status === "paused" ? ["membership_paused" as const] : facts.status === "completed" ? ["membership_completed" as const] : []),
    ...(facts.levelKnown === false ? ["level_missing" as const] : []),
    ...(facts.cvApproved ? [] : ["cv_missing" as const]),
    ...(facts.videoLinked ? [] : ["video_missing" as const]),
  ];
}
