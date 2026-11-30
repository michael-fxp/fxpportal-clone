import { z } from "zod";
import type { CvSource, CvStatus } from "./cv";
import type { VideoStatus } from "./video";

/*
 * Issue #163: a player deletes their own uploaded CV, or withdraws their own highlight submission, before the team starts work on it.
 * These are the rules both the server and the cards use, so a button only shows where the API would accept it.
 */

/** A CV the player uploaded themself, still waiting on the team's check or failed by it. Generated CVs, and anything later, go through support. */
export const CV_DELETE_STATUSES: readonly CvStatus[] = ["own_check", "own_failed"];
export const cvDeletable = (cv: { status: CvStatus; source: CvSource; hasFile?: boolean } | null | undefined) =>
  !!cv && cv.source === "own" && CV_DELETE_STATUSES.includes(cv.status) && cv.hasFile !== false;

/** A submission the admin has not passed to an editor yet. With an editor, or from Ready for editing on, it stays. */
export const VIDEO_WITHDRAW_STATUSES: readonly VideoStatus[] = ["admin_review", "files_missing"];
export const videoWithdrawable = (video: { status: VideoStatus; assignedEditorId: string | null } | null | undefined) =>
  !!video && VIDEO_WITHDRAW_STATUSES.includes(video.status) && video.assignedEditorId === null;

/** The CV file's ID: the last part of its key `cv/<contact>/<32 hex>.pdf`. The server rebuilds the key from the session's contact, never from a path sent by the browser. */
export const CV_FILE_ID = /^[0-9a-f]{32}\.pdf$/;
export const cvFileIdOf = (fileKey: string | null | undefined) => {
  const id = fileKey?.split("/").at(-1) ?? "";
  return CV_FILE_ID.test(id) ? id : undefined;
};
export const cvDeleteSchema = z.object({ fileId: z.string().regex(CV_FILE_ID) }).strict();
export const videoWithdrawSchema = z.object({ id: z.string().min(1).max(64) }).strict();

export const WITHDRAW_MESSAGES = {
  cvChanged: "Your CV has changed. Reload the page.",
  videoChanged: "This video is not at that step any more. Reload the page.",
  bad: "Reload the page and try again.",
  tooMany: "Too many attempts. Try again later.",
} as const;

/** The confirm dialogs' words (the issue's copy). */
export const CV_DELETE_CONFIRM = { title: "Delete your CV?", description: "You can upload a new one or fill in the CV form.", confirm: "Delete CV" } as const;
export const VIDEO_WITHDRAW_CONFIRM = { title: "Withdraw your highlight submission?", description: "Your photos and clips will be deleted and you can send a new one.", confirm: "Withdraw submission" } as const;
