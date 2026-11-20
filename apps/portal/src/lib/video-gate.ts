import type { PlayerCv } from "./cv";
import type { Player } from "./players";

/**
 * Video Highlights opens on an approved CV (issue #164, decision 5). One rule for `GET`/`POST /api/player/video`, the upload route (checked before any R2 write) and the wizard step.
 * Order: an existing video row (any status) keeps its state as today; else a GHL video link is `complete` as today; else an approved CV (own or Create with us) or a legacy GHL CV link
 * opens the form; else `cv_required`. The payment lock is the wizard's and still comes first, unchanged.
 */
export type VideoGate = "video" | "complete" | "form" | "cv_required";
export function videoUnlocked(player: Pick<Player, "videoUrl" | "cvUrl">, cv: Pick<PlayerCv, "status"> | null | undefined, videoRow: unknown): VideoGate {
  if (videoRow) return "video";
  if (player.videoUrl) return "complete";
  if (cv?.status === "approved" || player.cvUrl) return "form";
  return "cv_required";
}
export const CV_REQUIRED_MESSAGE = "Approve your CV first. Video Highlights opens once your CV is approved.";
