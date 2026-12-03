import type { PlayerCv } from "./cv";
import type { Player } from "./players";

/**
 * Issue #182: the CV form and footage upload open at the same time after payment. Video Highlights no longer waits for an approved CV (supersedes PR #165).
 * Issue #366: the old "Approve your CV first" lock (`cv_required`) is removed; nothing returned it since #182.
 * Order: an existing video row (any status) keeps its state; else a GHL video link is `complete`; else `form` is open immediately.
 */
export type VideoGate = "video" | "complete" | "form";
export function videoUnlocked(player: Pick<Player, "videoUrl" | "cvUrl">, _cv?: Pick<PlayerCv, "status"> | null, videoRow?: unknown): VideoGate {
  if (videoRow) return "video";
  if (player.videoUrl) return "complete";
  return "form";
}
