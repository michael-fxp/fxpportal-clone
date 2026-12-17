import { z } from "zod";
import type { HeightFlag } from "./height-flag";
import type { StatusTone } from "@fxp/design-system";
import { MAX_RECEIPT_BYTES, sniffReceipt } from "./receipt";
import { safeUrl } from "./players";
import type { AppEnvironment } from "./version";
import type { CvAnswers } from "./cv-answers";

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

const MOVES: Record<CvActor, Partial<Record<CvStatus, readonly CvStoredStatus[]>>> = {
  // Issue #182: "Upload my own CV" is removed; every player fills in the FXP CV form.
  player: { not_started: ["form_sent"], own_failed: ["form_sent"], form_sent: ["for_review"], ready_for_player: ["approved", "revision_requested"], revision_requested: ["for_review"] },
  // Issue #182: admin approves the generated CV once, at the end, for accuracy (for_review -> approved), or requests changes (for_review -> revision_requested).
  admin: { own_check: ["approved", "own_failed"], form_sent: ["for_review"], for_review: ["approved", "revision_requested", "ready_for_player"], revision_requested: ["ready_for_player"] },
};
export const CV_OWN_UPLOAD_REMOVED = "Uploading your own CV is no longer accepted. Fill in the FUTXPERFORM CV form instead.";
/**
 * Issue #164: moves that belong to one kind of CV. A portal CV (`portal_flow = 1`, answers sent from the portal form) is the player's turn in `form_sent` and `revision_requested`:
 * the player sends it to the team and the admin cannot move it by hand. A legacy CV (GHL form, or no answers row) keeps the admin's manual For Review and PDF resend.
 */
const PORTAL_ONLY: Partial<Record<CvActor, Partial<Record<CvStatus, readonly CvStoredStatus[]>>>> = { player: { revision_requested: ["for_review"] } };
const LEGACY_ONLY: Partial<Record<CvActor, Partial<Record<CvStatus, readonly CvStoredStatus[]>>>> = { admin: { form_sent: ["for_review"], revision_requested: ["ready_for_player"] } };
/** May this actor make this move? An admin cannot approve for a player, and a player cannot pass their own check. `portal` is true for a portal CV (issue #164). */
export const canMoveCv = (actor: CvActor, from: CvStatus, to: CvStoredStatus, portal = false) => {
  if (!(MOVES[actor][from]?.includes(to) ?? false)) return false;
  if (!portal && PORTAL_ONLY[actor]?.[from]?.includes(to)) return false;
  if (portal && LEGACY_ONLY[actor]?.[from]?.includes(to)) return false;
  return true;
};

/** The statuses waiting on an admin: the queue's default view, and "CV to review" in Next Action. A portal CV in `form_sent` or `revision_requested` waits on the player (issue #164). */
export const CV_NEEDS_ADMIN: readonly CvStatus[] = ["own_check", "form_sent", "for_review", "revision_requested"];
export const cvNeedsAdmin = (status: CvStatus, portal = false) => CV_NEEDS_ADMIN.includes(status) && !(portal && (status === "form_sent" || status === "revision_requested"));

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
 * Issue #182: stable hosted CV link for clubs and partners, `/cv/<contact id>`. Always serves the latest approved version, so links already sent stay up to date after regeneration.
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
export type PlayerCv = { status: CvStoredStatus; source: CvSource; note: string | null; hasFile: boolean; contactId?: string; reviewUrl?: string | null; portalFlow?: boolean; pdfRef?: string; /** Times approved (issue #87), for the public link. */ version?: number; /** Staff view: the player is held before Funds received (review round 5, item 2), so CV Review is not linked. */ held?: boolean; /** Issue #163: an own CV the player may delete, by its file's ID. */ fileId?: string };

/** One row of the admin's queue. */
export type CvQueueRow = { contactId: string; playerName: string; source: CvSource; status: CvStoredStatus; hasFile: boolean; reviewUrl: string | null; updatedAt: string; portalFlow?: boolean;
  /** Issue #490: a live player asked for a CV update and it is still open: the row waits on an admin although the CV stays approved. */ updateRequested?: boolean };
/** One stored version of a player's CV (issue #182), kept for admin history when the CV regenerates. */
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
  /** Issue #490: the live player's open CV update request (what should change), staff only. */ updateRequest?: { id: string; note: string; createdAt: string } | null };

/** What became of the email that follows a move. A failed email never undoes the move. */
export type CvMailResult = "sent" | "failed" | "refused" | "not_configured";
