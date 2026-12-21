import { cvCan, cvFlow } from "./cv";
import type { CvAction, CvActor, CvStatus } from "./cv";

/**
 * Issue #653, changed by issue #695: what the admin's review page offers, read from the CV lifecycle table (`CV_RULES` in lib/cv.ts) so the page has no status checks of its own. Pure: the page asks, tests assert.
 * `steps` is the Generate & Upload CV card: the `?cv=` CV Generator link (Copy, Open) on the left and the PDF upload on the right. The portal makes no PDF itself, so there is no regenerate action.
 */
export type CvReviewInput = { status: CvStatus; portal: boolean; hasFile: boolean; hasAnswers: boolean; /** Issue #654: in For Revision, who asked for the change. */ revisionBy?: CvActor };
export type CvReviewActions = {
  /** The generator link and the upload together: the Generate & Upload CV card. */
  steps: boolean; generator: boolean; upload: boolean;
  /** The other actions, after the steps. */
  openPdf: boolean; approve: boolean; failCheck: boolean; requestChanges: boolean; markForReview: boolean;
  /** The Next step line in plain words, and the line above the upload box when the upload is not part of the Generate & Upload CV card. */
  text: string; uploadText: string;
};

export const CV_STEPS_TEXT = "Copy or open the CV Generator link, make the PDF there, upload it here.";
/**
 * Issue #654: a portal CV in For Revision. The request is shown above, the player's own or the admin's; the change is made in the generator and uploaded, which is the only way out of this status.
 * When the admin asked, the player answers in Messages first.
 */
export const CV_REVISION_STEPS_TEXT = "Make the change in the generator, download the PDF, upload it here.";
export const CV_REVISION_ASKED_STEPS_TEXT = "The player replies in Messages. Then make the change in the generator, download the PDF, upload it here.";
export const CV_WAITING_TEXT: Partial<Record<CvStatus, string>> = {
  own_failed: "Waiting on the player: they upload again or choose the CV form.",
  ready_for_player: "Waiting on the player: they approve it or ask for a change.",
};
const PORTAL_FORM_TEXT = "The player is filling in the CV form in the portal. Nothing to do until they send it to the team.";

export function cvReviewActions(input: CvReviewInput): CvReviewActions {
  const { status, portal } = input, flow = cvFlow(portal), can = (action: CvAction) => cvCan("admin", status, flow, action);
  const generator = can("generator_link") && input.hasAnswers, upload = can("upload"), steps = generator && upload;
  // A CV in For Review is checked against its PDF: with no PDF on file the page offers no approval, and a legacy CV no change request. A portal CV in For Review has no PDF until the admin uploads one
  // (the portal made one at submit before issue #695), so its change request stays open: the mockup shows Request changes beside Upload PDF.
  const checked = status !== "for_review" || input.hasFile, approve = can("approve") && checked, failCheck = can("fail_check");
  const actions = {
    steps, generator, upload,
    openPdf: input.hasFile && (approve || failCheck),
    approve, failCheck, requestChanges: can("request_changes") && (checked || portal), markForReview: can("mark_for_review"),
  };
  return { ...actions, text: nextStepText(input, actions), uploadText: upload && !steps ? (status === "for_review" ? "Upload the prepared PDF. The player is emailed." : "The change request is shown above. Upload the new PDF once the CV is changed. The player is emailed.") : "" };
}

function nextStepText(input: CvReviewInput, actions: Omit<CvReviewActions, "text" | "uploadText">): string {
  if (actions.steps) return input.status !== "revision_requested" ? CV_STEPS_TEXT : input.revisionBy === "admin" ? CV_REVISION_ASKED_STEPS_TEXT : CV_REVISION_STEPS_TEXT;
  if (actions.failCheck) return input.hasFile ? "Open the PDF, check it is a real, readable CV, then approve it or fail the check." : "The player has no PDF on file yet.";
  if (actions.markForReview) return "The player has the form in the portal. The portal cannot see whether it was sent, so move this on once GHL's form notification arrives.";
  if (actions.approve) return "Open the PDF, check it for accuracy, then approve it once or ask the player to update their answers.";
  if (input.status === "form_sent" && input.portal) return PORTAL_FORM_TEXT;
  return CV_WAITING_TEXT[input.status] ?? "";
}
