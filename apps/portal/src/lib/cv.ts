import { z } from "zod";
import type { HeightFlag } from "./height-flag";
import type { StatusTone } from "@fxp/design-system";
import { MAX_RECEIPT_BYTES, sniffReceipt } from "./receipt";
import { safeUrl } from "./players";
import type { AppEnvironment } from "./version";
import type { CvAnswers } from "./cv-answers";
import type { CvLinkHistoryEntry } from "./cv-link-switch";

/**
 * The CV workflow's rules (plan 0075). Pure: the one table of allowed moves, the labels and the file check. The server enforces the moves (`server/cv.ts`); the pages only choose which buttons to show.
 * `not_started` has no database row. An approved CV has no next move: reopening it belongs to plan 0077.
 */
export const CV_STORED_STATUSES = ["own_check", "own_failed", "form_sent", "for_review", "ready_for_player", "revision_requested", "approved"] as const;
export type CvStoredStatus = typeof CV_STORED_STATUSES[number];
export type CvStatus = "not_started" | CvStoredStatus;
export type CvSource = "own" | "generated";
export type CvActor = "player" | "admin";

/** The words admins read. They reuse plans 0021 and 0029. */
export const CV_STATUS_LABEL: Record<CvStatus, string> = {
  not_started: "Not started", own_check: "Own CV check", own_failed: "Check failed", form_sent: "Form sent", for_review: "For Review", ready_for_player: "Sent to Player", revision_requested: "For Revision", approved: "Approved",
};
/** The words a player reads. "Form sent" is an admin's word: the portal cannot tell whether the form was filled. */
export const CV_PLAYER_LABEL: Record<CvStatus, string> = {
  not_started: "Add your CV", own_check: "We're checking your CV", own_failed: "Your CV needs a change", form_sent: "Complete your CV form", for_review: "With the team", ready_for_player: "Review your CV", revision_requested: "With the team", approved: "Approved",
};
export const CV_STATUS_TONE: Record<CvStatus, StatusTone> = {
  not_started: "neutral", own_check: "warning", own_failed: "danger", form_sent: "neutral", for_review: "warning", ready_for_player: "info", revision_requested: "warning", approved: "success",
};

export const CV_OWN_UPLOAD_REMOVED = "Uploading your own CV is no longer accepted. Fill in the FUTXPERFORM CV form instead.";

/**
 * Issue #653: the CV lifecycle as ONE table, keyed by (status, actor, action). Every other place that asks "what may happen now" reads it: the server's moves (`server/cv.ts`), the
 * form-open check (`server/cv-answers.ts`), the admin's review page, the player's CV card and the queue's "needs an admin".
 *
 * `flows` says which kind of CV the row is for (issue #164). A portal CV (`portal_flow = 1`, answers sent from the portal form) is the CV Generator flow: the admin copies or opens the `?cv=` CV Generator link
 * (`generator_link`, issue #695), makes the PDF in the generator and uploads it. The portal makes no PDF itself. A legacy CV (GHL form, or no answers row) keeps the manual For Review move and the admin's own PDF.
 * `to` is the status the action moves the CV to, or null for an action that moves nothing (it still needs the row to be allowed).
 * The side effects of an action sit on its row: the player's in-app notice (`playerNotice`), the admins' (`adminNotice`), the email (`mail`), and `file` for an action that takes the admin's PDF.
 * An action that is not in the table is refused, so a new rule is a new row, not a new branch.
 */
export type CvFlow = "portal" | "legacy";
export const cvFlow = (portal?: boolean): CvFlow => (portal ? "portal" : "legacy");
export type CvAction = "start_form" | "send_to_team" | "approve" | "ask_change" | "request_changes" | "fail_check" | "mark_for_review" | "upload" | "replace" | "generator_link";
export type CvNoticeKind = "cv_ready" | "cv_revised" | "cv_failed" | "cv_approved" | "cv_changes_requested" | "cv_change_request" | "cv_updated" | "cv_update_declined" | "cv_update_request";
/** The email an action sends after it: the player's "CV ready" (also for a revised PDF), "needs a change", "approved", and "updated" (a replaced approved CV). */
export type CvMailKind = "cv_ready" | "cv_failed" | "cv_approved" | "cv_updated";
export type CvRule = { actor: CvActor; from: CvStatus; action: CvAction; flows: readonly CvFlow[]; to: CvStoredStatus | null; playerNotice?: CvNoticeKind; adminNotice?: CvNoticeKind; mail?: CvMailKind; file?: true };

const BOTH: readonly CvFlow[] = ["portal", "legacy"], PORTAL: readonly CvFlow[] = ["portal"], LEGACY: readonly CvFlow[] = ["legacy"];
export const CV_RULES: readonly CvRule[] = [
  // The player. Issue #182: "Upload my own CV" is removed; every player fills in the FXP CV form. A new CV has no answers row yet, so it counts as legacy until the first submit.
  { actor: "player", from: "not_started", action: "start_form", flows: BOTH, to: "form_sent" },
  { actor: "player", from: "own_failed", action: "start_form", flows: BOTH, to: "form_sent" },
  { actor: "player", from: "form_sent", action: "send_to_team", flows: BOTH, to: "for_review" },
  { actor: "player", from: "ready_for_player", action: "approve", flows: BOTH, to: "approved", mail: "cv_approved" },
  { actor: "player", from: "ready_for_player", action: "ask_change", flows: BOTH, to: "revision_requested", adminNotice: "cv_change_request" },
  // The admin, quick check of an own CV (older records).
  { actor: "admin", from: "own_check", action: "approve", flows: BOTH, to: "approved", playerNotice: "cv_approved", mail: "cv_approved" },
  { actor: "admin", from: "own_check", action: "fail_check", flows: BOTH, to: "own_failed", playerNotice: "cv_failed", mail: "cv_failed" },
  // The admin, a legacy GHL form: the manual For Review move, a direct approval, and the PDF.
  { actor: "admin", from: "form_sent", action: "mark_for_review", flows: LEGACY, to: "for_review" },
  { actor: "admin", from: "for_review", action: "approve", flows: LEGACY, to: "approved", playerNotice: "cv_approved", mail: "cv_approved" },
  // The admin, a portal CV (issue #653, link from #675 and #695): the `?cv=` CV Generator link has the answers and the photo, the PDF is made there and uploaded. An approved CV always has an uploaded PDF, so there is no approval from For Review.
  { actor: "admin", from: "for_review", action: "generator_link", flows: PORTAL, to: null },
  { actor: "admin", from: "for_review", action: "upload", flows: BOTH, to: "ready_for_player", playerNotice: "cv_ready", mail: "cv_ready", file: true },
  { actor: "admin", from: "for_review", action: "request_changes", flows: BOTH, to: "revision_requested", playerNotice: "cv_changes_requested" },
  // Issue #654: a change request is a note. The player does not edit or resend the form: the admin makes the change in the generator (the link shows in For Revision too) and uploads
  // the new PDF, which is the only move out of For Revision. The player is told "revised" in the portal and by the same "CV ready" email.
  { actor: "admin", from: "revision_requested", action: "generator_link", flows: PORTAL, to: null },
  { actor: "admin", from: "revision_requested", action: "upload", flows: BOTH, to: "ready_for_player", playerNotice: "cv_revised", mail: "cv_ready", file: true },
  // Issue #490: a replaced approved CV, on the live player's update request. The status stays approved.
  { actor: "admin", from: "approved", action: "replace", flows: BOTH, to: null, playerNotice: "cv_updated", mail: "cv_updated", file: true },
];

/** The row for this action now, or undefined when it is not allowed. */
export const cvRule = (actor: CvActor, from: CvStatus, action: CvAction, flow: CvFlow) => CV_RULES.find(rule => rule.actor === actor && rule.from === from && rule.action === action && rule.flows.includes(flow));
/** The actions this actor may take on a CV in `status`, in the table's order. The review page and the player's card show buttons from this, and the server enforces the same rows. */
export const cvActions = (actor: CvActor, status: CvStatus, flow: CvFlow): readonly CvAction[] => CV_RULES.filter(rule => rule.actor === actor && rule.from === status && rule.flows.includes(flow)).map(rule => rule.action);
export const cvCan = (actor: CvActor, status: CvStatus, flow: CvFlow, action: CvAction) => cvRule(actor, status, action, flow) !== undefined;
/** May this actor move the CV from `from` to `to`? An admin cannot approve for a player, and a player cannot pass their own check. `portal` is true for a portal CV (issue #164). */
export const canMoveCv = (actor: CvActor, from: CvStatus, to: CvStoredStatus, portal = false) => CV_RULES.some(rule => rule.actor === actor && rule.from === from && rule.to === to && rule.flows.includes(cvFlow(portal)));
/** The statuses where the player's form is open to save and send besides a new CV (failed check, form sent), whatever the CV's flow. A change request in For Revision is a note, so the form is closed there (issue #654). */
export const cvFormStatuses = (): readonly CvStoredStatus[] => [...new Set(CV_RULES.filter(rule => rule.actor === "player" && (rule.action === "start_form" || rule.action === "send_to_team") && rule.from !== "not_started").map(rule => rule.from as CvStoredStatus))];

/** The statuses waiting on an admin: the queue's default view and the dashboard count. It is when the admin has a move that leaves the status; a portal CV in `form_sent` waits on the player (issue #164). For Revision asked by the team stays here too, since only an admin upload ends it; Next Action words that case first (issue #654). */
export const cvNeedsAdmin = (status: CvStatus, portal = false) => CV_RULES.some(rule => rule.actor === "admin" && rule.from === status && rule.to !== null && rule.flows.includes(cvFlow(portal)));
/** Who asked for a change: the actor of the table's row that moves a CV from `askedFrom` to For Revision (the player from Ready for player, an admin from For Review). Undefined for any other status. */
export const cvRevisionBy = (askedFrom: CvStatus): CvActor | undefined => CV_RULES.find(rule => rule.from === askedFrom && rule.to === "revision_requested")?.actor;
/** In For Revision the player has something to do only when the admin asked: reply to the team in Messages. A change the player asked for is the team's work. */
export const cvAwaitsPlayer = (status: CvStatus | null | undefined, revisionBy: CvActor | null | undefined) => status === "revision_requested" && revisionBy === "admin";

export const CV_NOTE_MAX = 2000;
const note = z.string().trim().min(1, "Add a note.").max(CV_NOTE_MAX, `Keep the note to ${CV_NOTE_MAX} characters.`);

/** The first 16 hex of SHA-256 of the PDF's storage key (issue #164): the PDF the player was shown. Approve and Request changes send it back, so a stale tab cannot decide on a newer PDF. */
export const CV_PDF_REF = /^[0-9a-f]{16}$/;
const pdfRef = z.string().regex(CV_PDF_REF);
/** The body of POST /api/player/cv/decision. Request changes needs a note. */
export const cvDecisionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve"), pdfRef }).strict(),
  z.object({ action: z.literal("revise"), note, pdfRef }).strict(),
]);

/** The body of POST /api/cv-review/[id]/status. The move to `ready_for_player` is the file route's, because it needs the PDF. */
export const cvAdminMoveSchema = z.discriminatedUnion("to", [
  // Issue #360: `heightChecked` is the tick "I've checked the height flag", needed when the CV's height is flagged.
  z.object({ to: z.literal("approved"), heightChecked: z.literal(true).optional() }).strict(),
  z.object({ to: z.literal("own_failed"), note }).strict(),
  z.object({ to: z.literal("revision_requested"), note }).strict(),
  z.object({ to: z.literal("for_review"), reviewUrl: z.string().trim().max(2048).optional() }).strict(),
]);
export const CV_REVIEW_URL_MESSAGE = "Enter the CV review link as a full web address.";
/** A pasted CV review link: empty is no link, anything that is not a web address is undefined, which the caller refuses. */
export const cvReviewUrl = (value: string | undefined) => { const text = value?.trim() ?? ""; if (!text) return ""; return safeUrl(text) || undefined; };

/** The CV form's address from `CV_FORM_URL`, or "" when it counts as unset: it must pass `safeUrl` and be https, and only a local run may use http. There is no default, on purpose: see the plan's Risks on the admin editor. */
export function cvFormAddress(raw: string | undefined, environment: AppEnvironment): string {
  const address = safeUrl(raw);
  if (!address) return "";
  return address.startsWith("https://") || environment === "local" ? address : "";
}
/** The CV form's fields this fills from the player's GHL contact, by the form's query keys (GHL forms read `first_name`, `last_name`, `email`, `phone` and `date_of_birth`). */
export type CvPrefill = { firstName?: string; lastName?: string; email?: string; phone?: string; dateOfBirth?: string | number | null };
/** Day of a GHL date of birth as YYYY-MM-DD, or "" when it is not a date. */
const birthDay = (value: CvPrefill["dateOfBirth"]) => { if (value === null || value === undefined || value === "") return ""; const date = new Date(value); return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10); };
/** The form's address with the player's details added, so the form opens filled in. Empty values are left out; "" stays "" (no form). Owner decision 17 Nov 2026: prefill, even though the values travel in the address. */
export function cvFormPrefilled(address: string, data: CvPrefill): string {
  if (!address) return "";
  const url = new URL(address);
  const values: [string, string][] = [["first_name", data.firstName ?? ""], ["last_name", data.lastName ?? ""], ["email", data.email ?? ""], ["phone", data.phone ?? ""], ["date_of_birth", birthDay(data.dateOfBirth)]];
  for (const [key, value] of values) if (value.trim()) url.searchParams.set(key, value.trim());
  return url.toString();
}
export const CV_FORM_UNSET_MESSAGE = "The CV form is not available right now. Upload your own CV, or try again later.";

/** Where a stored CV opens: the player's own route, which reads the contact from the session, and the admins' route. */
export const CV_OWN_FILE = "/api/player/cv/file";
export const cvReviewFile = (contactId: string) => `/api/cv-review/${encodeURIComponent(contactId)}/file`;
/**
 * The public link of an approved CV (issue #87): `/cv/<version>/<contact id>/file`, anyone with it can open the PDF. The version is how many times the CV has been
 * approved, four digits (the first approval is 0001). Only the current approved version opens; an older version's link answers 404 because its file was replaced.
 */
export const publicCvFile = (version: number, contactId: string) => `/cv/${String(version).padStart(4, "0")}/${encodeURIComponent(contactId)}/file`;
export const CV_VERSION = /^\d{4}$/;
/**
 * Plan 0113: the partner page of an approved CV, `/cv/<version>/<contact id>`. Partners (anyone with the link) see only the copy an admin confirmed, without contact details and with no Download.
 * Copy links of approved CVs use this address; `/file` stays for links already sent and now serves only that copy, to the page's viewer.
 */
export const publicCvPage = (version: number, contactId: string) => `/cv/${String(version).padStart(4, "0")}/${encodeURIComponent(contactId)}`;
/**
 * Issue #182: stable hosted CV link for clubs and partners, `/cv/<contact id>`. Always serves the latest approved version, so links already sent stay up to date after a replacement.
 */
export const hostedCvPage = (contactId: string) => `/cv/${encodeURIComponent(contactId)}`;
export const hostedCvFile = (contactId: string) => `/cv/${encodeURIComponent(contactId)}/file`;
/** The header the partner page's viewer sends with its fetch of `/file?viewer=1`; any other open of `/file` is sent to the page. */
export const CV_VIEWER_HEADER = "x-fxp-viewer";

export const CV_ACCEPT = "application/pdf";
export const CV_TYPE_LABEL = "PDF file";
export const CV_PROMPT = "Drag your PDF here, or choose a file";
export const CV_MESSAGES = {
  missing: "Choose your CV as a PDF file.",
  empty: "Choose a PDF file that is not empty.",
  tooLarge: `Choose a PDF up to ${MAX_RECEIPT_BYTES / 1024 / 1024} MB.`,
  type: "Choose a valid PDF file.",
  content: "This file's content is not a PDF. Choose a valid PDF file.",
} as const;
/** The notice when Upload is pressed with no file: why the last file was refused if one was, because that is the reason there is no file. Otherwise the general line. */
export const cvNoFileNotice = (current: string, general: string) => current || general;
export type CvFileCheck = { ok: true } | { ok: false; status: 400 | 413 | 415; message: string };

/** PDF only, by name, declared type and first bytes. The receipts' image types are not allowed here, so this does not use `checkReceiptFile`. Used in the browser before an upload and again on the server. */
export async function checkCvFile(file: { name: string; type: string; size: number; slice: (start: number, end: number) => { arrayBuffer: () => Promise<ArrayBuffer> } }): Promise<CvFileCheck> {
  if (!file.size) return { ok: false, status: 400, message: CV_MESSAGES.empty };
  if (file.size > MAX_RECEIPT_BYTES) return { ok: false, status: 413, message: CV_MESSAGES.tooLarge };
  if (file.type.toLowerCase() !== CV_ACCEPT || !file.name.toLowerCase().endsWith(".pdf")) return { ok: false, status: 415, message: CV_MESSAGES.type };
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer().catch(() => new ArrayBuffer(0)));
  return sniffReceipt(head) === "pdf" ? { ok: true } : { ok: false, status: 415, message: CV_MESSAGES.content };
}

/**
 * What Player Detail holds about the CV. The admin's copy has `contactId` and `reviewUrl`; `toPlayerView` drops both. Issue #164: `portalFlow` marks a portal CV (answers from the
 * portal form), and `pdfRef` (player view, `ready_for_player` with a PDF) names the PDF shown, for the decision and the file link.
 */
export type PlayerCv = { status: CvStoredStatus; source: CvSource; note: string | null; hasFile: boolean; contactId?: string; reviewUrl?: string | null; portalFlow?: boolean; pdfRef?: string; /** Times approved (issue #87), for the public link. */ version?: number; /** Staff view: the player is held before Funds received (review round 5, item 2), so CV Review is not linked. */ held?: boolean; /** Issue #163: an own CV the player may delete, by its file's ID. */ fileId?: string;
  /** Issue #654: in For Revision, who asked for the change (derived from the move's table row, so a guardian acting for the player is still "player"). */ revisionBy?: CvActor;
  /** Issue #727: the player was anonymised, so the CV file is gone. `status` still holds the last step it reached. */ removed?: true };

/** One row of the admin's queue. */
export type CvQueueRow = { contactId: string; playerName: string; source: CvSource; status: CvStoredStatus; hasFile: boolean; reviewUrl: string | null; updatedAt: string; portalFlow?: boolean;
  /** Issue #490: a live player asked for a CV update and it is still open: the row waits on an admin although the CV stays approved. */ updateRequested?: boolean };
/** One stored version of a player's CV (issue #182), kept for admin history. The portal no longer makes a PDF (issue #695): the first three triggers only name versions it made earlier; new ones are `admin_upload`. */
export type CvVersionTrigger = "form_submit" | "video_approved" | "admin_regenerate" | "admin_upload";
export type CvVersion = { id: string; versionNumber: number; fileName: string; highlightVideoUrl: string | null; trigger: CvVersionTrigger; createdAt: string };

/** Issue #619: the audit action written when a player or guardian uploads a PDF to prefill the CV form (metadata `{ contactId, key }`); the actor is the account that acted. */
export const CV_PREFILL_UPLOADED = "cv.prefill_uploaded";
/** Who uploaded a prefill PDF and when, for the review page's CV history (the upload moves no status, so it is no `history` entry). */
export type CvPrefillUpload = { id: string; actorName: string | null; at: string };

/** The admin's review page. `history` is newest first. */
/** `firstUpload` marks an entry derived from the record itself (plan 0087): an older record whose first upload has no event, so with no events at all the history shows one "First upload" entry at `created_at`. */
/** Issue #164: `answers` is the submitted copy (never the live draft), `submissionId` the submission it belongs to, `latestNote` the newest change-request note. */
export type CvReview = CvQueueRow & { fileName: string | null; approvedAt: string | null; history: { id: string; from: CvStatus; to: CvStoredStatus; note: string | null; actorName: string | null; at: string; firstUpload?: boolean; /** Issue #360: the height flag ticked on this approval. */ heightCheck?: string | null }[]; answers?: CvAnswers | null;
  /** Issue #360: the height flag of the submitted answers (staff only), null when there is nothing to check. */ heightFlag?: HeightFlag | null; submissionId?: string | null; latestNote?: string | null; generatorUrl?: string; versions?: CvVersion[];
  /** Issue #366: the player's first funds are not confirmed yet: Approve shows "Waiting for funds" and the server refuses it. */ waitingForFunds?: boolean;
  /** Issue #619: the prefill PDFs the player or their guardian uploaded, newest first. */ prefillUploads?: CvPrefillUpload[];
  /** Issue #667: the GHL CV Link rows (switched, or not switched and why), newest first. */ cvLinks?: CvLinkHistoryEntry[];
  /** Issue #654: who asked for the newest change, when there was one. The note is `latestNote`. */ revisionBy?: CvActor;
  /** Issue #490: the live player's open CV update request (what should change), staff only. */ updateRequest?: { id: string; note: string; createdAt: string } | null };

/** What became of the email that follows a move. A failed email never undoes the move. */
export type CvMailResult = "sent" | "failed" | "refused" | "not_configured";
