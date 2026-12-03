import type { ProgressStep } from "@fxp/design-system";
import type { VideoStatus } from "./video";

/**
 * The player's highlight video as five steps (issue #143). Issue #368: no longer a stepper of its own; the journey tracker's Video sub-step names the stop it is at.
 * The admin's check and the hand-over to an editor are not the player's steps, so they read as Team check and Editing.
 */
export const VIDEO_STEPS: readonly ProgressStep[] = [
  { title: "Send your footage", description: "Photos and clips" },
  { title: "Team check", description: "We check your files" },
  { title: "Editing", description: "An editor makes your video" },
  { title: "Your review", description: "Approve or ask for a change" },
  { title: "Done", description: "Your video is ready" },
];

export type VideoProgress = { steps: readonly ProgressStep[]; current: number; error: boolean };

const withDescription = (index: number, description: string) => VIDEO_STEPS.map((step, at) => at === index ? { ...step, description } : step);

/** Where the player's video is, from its status. No status is footage not sent yet; `done` (a portal video, or a GHL video link) completes every step. Files missing needs the player, so it is the one error. */
export function videoProgress(status: VideoStatus | null, done = false): VideoProgress {
  if (done || status === "done") return { steps: VIDEO_STEPS, current: VIDEO_STEPS.length, error: false };
  switch (status) {
    case null: return { steps: VIDEO_STEPS, current: 0, error: false };
    case "uploaded": case "admin_review": return { steps: VIDEO_STEPS, current: 1, error: false };
    case "files_missing": return { steps: withDescription(1, "Some files are missing: send them again"), current: 1, error: true };
    case "ready_for_editing": case "editing": case "final_review": return { steps: VIDEO_STEPS, current: 2, error: false };
    case "revision": return { steps: withDescription(2, "Making your changes"), current: 2, error: false };
    case "player_review": return { steps: VIDEO_STEPS, current: 3, error: false };
  }
}
