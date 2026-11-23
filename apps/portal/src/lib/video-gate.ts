import type { PlayerCv } from "./cv";
import type { Player } from "./players";

/**
 * Issue #182: the CV form and footage upload open at the same time after payment. Video Highlights no longer waits for an approved CV (supersedes PR #165).
 * Order: an existing video row (any status) keeps its state; else a GHL video link is `complete`; else `form` is open immediately.
 */
export type VideoGate = "video" | "complete" | "form" | "cv_required";
export function videoUnlocked(player: Pick<Player, "videoUrl" | "cvUrl">, _cv?: Pick<PlayerCv, "status"> | null, videoRow?: unknown): VideoGate {
  if (videoRow) return "video";
  if (player.videoUrl) return "complete";
  return "form";
}
export const CV_REQUIRED_MESSAGE = "Approve your CV first. Video Highlights opens once your CV is approved.";
