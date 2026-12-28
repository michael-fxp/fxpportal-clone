import { longDay } from "./dates";

/**
 * Issue #822: a player with too few clips says so on the video step and goes on with their other steps. It is a mark for the staff only: the team contacts the player by hand and
 * the portal sends the player and the parent nothing. The video step stays not done, and sending footage removes the mark.
 */
export const TOO_FEW_CLIPS_PATH = "/api/player/video/too-few-clips";

/* The player's copy. */
export const TOO_FEW_CLIPS_BUTTON = "I don't have enough clips yet";
export const TOO_FEW_CLIPS_CONFIRM = {
  title: "Skip your footage for now?",
  description: "We tell the team that you don't have enough clips yet, and they will contact you. Your profile cannot go live without footage. You can still send it here at any time.",
  confirm: "Skip for now",
};
export const TOO_FEW_CLIPS_FAILED = "This could not be saved. Try again.";
export const FOOTAGE_ALREADY_SENT = "Your footage is already in. Reload the page.";
export const TOO_FEW_CLIPS_SUB = "Not enough clips yet";

/* The staff's copy. */
export const NO_CLIPS_YET = "No clips yet";
/** "since December 28, 2026", in the business time zone. */
export const noClipsSince = (markedAt: string, zone = "Asia/Manila") => `since ${longDay(markedAt, zone)}`;
