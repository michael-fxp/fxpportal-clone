import { z } from "zod";
import type { CvStoredStatus } from "./cv";
import type { FilmingGuideGate } from "./filming-guide";
import type { VideoStatus } from "./video";

/**
 * Issue #490 (epic #474 W3, owner decision 8 Dec 2026): a live player's two self-service actions on Me, pure.
 * - Request a CV update: staff replace the approved CV; its status never leaves `approved`, so Download CV and Share card keep working. One open request at a time.
 * - Send new footage: a new `player_videos` row (`is_update`) that goes through the normal board, with an "Update" badge. The previous final video (or GHL link) stays public.
 * The player stays live the whole time (`videoPhase` in player-wizard.ts reads `videoDoneBefore`). A player who is not live sees neither action; staff, partners and parents never do.
 */
export const CV_UPDATE_NOTE_MAX = 1000;
const updateNote = (empty: string) => z.string().trim().min(1, empty).max(CV_UPDATE_NOTE_MAX, `Keep it to ${CV_UPDATE_NOTE_MAX.toLocaleString("en-GB")} characters.`);
/** The player's request: what should change on the CV. Strict, so no contact or account ID can be sent. */
export const cvUpdateRequestSchema = z.strictObject({ note: updateNote("Say what should change on your CV.") });
/** Staff decline a request with a note for the player. */
export const cvUpdateDeclineSchema = z.strictObject({ note: updateNote("Add a note for the player.") });

export const CV_UPDATE_TITLE = "Request a CV update";
export const CV_UPDATE_LABEL = "What should change?";
export const CV_UPDATE_HELP = "Tell the team what to change, for example a new club, your height or a new position. Your current CV stays live until the new one is ready.";
export const CV_UPDATE_OPEN = "You already asked for a CV update. The team will tell you when it is done.";
export const CV_UPDATE_NO_CV = "You can ask for a CV update once your CV is approved.";
export const CV_UPDATE_SENT = "Sent. The team will update your CV and tell you when it is done. Your current CV stays live meanwhile.";
export const SELF_SERVICE_NOT_LIVE = "This opens once your profile is live.";
export const NEW_FOOTAGE_TITLE = "Send new footage";
export const NEW_FOOTAGE_NOT_READY = "You can send new footage once your highlight video is done.";
export const NEW_FOOTAGE_OPEN = "Your new footage is already with the team.";
export const NEW_FOOTAGE_SENT = "Sent. Your new footage is with the team. Your current highlight video stays live until the new one is done.";
/** The Editing board's badge on new footage from a live player. */
export const UPDATE_BADGE = "Update";
/** Staff side. */
export const CV_UPDATE_REQUESTED = "Update requested";
export const CV_REPLACED_NOTE = "Approved CV replaced after the player's update request";
export const CV_UPDATE_NOT_OPEN = "This update request is already closed. Reload the page.";
export const CV_UPDATE_NOT_APPROVED = "Only an approved CV can be replaced.";

export type CvUpdateRequest = { id: string; note: string; createdAt: string };
/** What Me offers a player. null: the action is not shown. `open`: a request or new footage is with the team. */
export type SelfService = {
  cvUpdate: { state: "available" } | { state: "open"; requestedAt: string } | null;
  newFootage: { state: "available"; label: string; guide?: FilmingGuideGate } | { state: "open"; status: VideoStatus } | null;
  /** Issue #502 decision 4: a Paused or Completed membership; both actions are refused and Me shows this line instead. */ readOnly?: string;
};
export const NO_SELF_SERVICE: SelfService = { cvUpdate: null, newFootage: null };

/** The state of the two actions from the player's facts. `video` is the newest video (`isUpdate`: new footage from a live player); `ghlVideo`: a GHL highlight link is on file. */
export function selfServiceActions(input: { live: boolean; cv: CvStoredStatus | null; openRequestAt: string | null; video: { status: VideoStatus; isUpdate: boolean } | null; ghlVideo: boolean }): Omit<SelfService, "newFootage"> & { newFootage: { state: "available" } | { state: "open"; status: VideoStatus } | null } {
  if (!input.live) return NO_SELF_SERVICE;
  const cvUpdate = input.cv !== "approved" ? null : input.openRequestAt ? { state: "open" as const, requestedAt: input.openRequestAt } : { state: "available" as const };
  const video = input.video;
  const newFootage = video
    ? (video.status === "done" ? { state: "available" as const } : video.isUpdate ? { state: "open" as const, status: video.status } : null)
    : input.ghlVideo ? { state: "available" as const } : null;
  return { cvUpdate, newFootage };
}

/** Whether new footage may be sent now: the newest video is done, or there is none and a GHL highlight link is on file. */
export const canSendNewFootage = (video: { status: VideoStatus } | null, ghlVideo: boolean) => (video ? video.status === "done" : ghlVideo);
