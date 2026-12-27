/** Issue #819: the words of the admin's record that the player approved a CV staff attached, imported or approved. */
export const CV_RECORD_APPROVAL = "The player has approved this CV";
export const CV_RECORD_TITLE = "The player has not approved this CV in the portal";
export const CV_RECORD_HELP = "An editor can be assigned only when the player has approved the CV. If the player told you that they approve this PDF, record it here. The player gets no notice or email, and the hosted link stays open.";
export const CV_RECORD_CONFIRM = "The CV history keeps your name and the time. It counts for this PDF only: a new PDF needs the player's approval again.";
export const CV_RECORDED_NOTICE = "The player's approval is recorded.";
export const CV_RECORD_STALE = "This CV changed since the page loaded. Reload the page and check the PDF again.";
export const CV_RECORD_NOT_NEEDED = "This CV does not need a recorded approval. Reload the page to see where it stands.";
export const cvRecordedLine = (actorName: string | null) => `The player's approval recorded${actorName ? ` by ${actorName}` : ""}`;
/** One recorded approval, for the CV history. */
export type CvApprovalRecord = { id: string; at: string; actorName: string | null };
