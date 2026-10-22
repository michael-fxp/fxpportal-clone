import { z } from "zod";
import { RECEIPT_TYPES, RESPONDENT_ROLES, formatBytes, paymentChannelLabel, whatsappNumber } from "./onboarding";
import type { OnboardingAnswers } from "./onboarding";

/**
 * Player Approvals: the review queue for public onboarding submissions. Shared by the API and the pages, so it is pure (no server APIs, no React).
 * A submission is pending_review until the approver records a decision; approved is final, and a corrected form is a new submission.
 */

export const APPROVAL_STATUSES = ["pending_review", "approved", "changes_requested", "rejected"] as const;
export type ApprovalStatus = typeof APPROVAL_STATUSES[number];

/** Tab labels, in the order the queue shows them. */
export const APPROVAL_VIEWS: readonly { value: ApprovalStatus; label: string; status: string }[] = [
  { value: "pending_review", label: "Pending", status: "Pending review" },
  { value: "approved", label: "Approved", status: "Approved" },
  { value: "changes_requested", label: "Changes requested", status: "Changes requested" },
  { value: "rejected", label: "Rejected", status: "Rejected" },
];
export const approvalStatusLabel = (status: string) => APPROVAL_VIEWS.find(view => view.value === status)?.status ?? status;

/** Decisions the approver can record, the status each one moves the submission to, and the words used for them. */
export const DECISIONS = ["approve", "request_changes", "reject"] as const;
export type Decision = typeof DECISIONS[number];
export const DECISION_STATUS: Record<Decision, Exclude<ApprovalStatus, "pending_review">> = { approve: "approved", request_changes: "changes_requested", reject: "rejected" };
export const DECISION_LABEL: Record<Decision, string> = { approve: "Approve", request_changes: "Request changes", reject: "Reject" };
/** Reasons for rejecting and for change requests (the same limit as a pause reason). */
export const REASON_MAX = 1000;

/** The body of a decision. `version` is the submission version the approver was looking at (a stale view gets a 409). */
export const decisionSchema = z.strictObject({
  decision: z.enum(DECISIONS),
  reason: z.string().max(REASON_MAX, `Keep the reason under ${REASON_MAX} characters.`).optional(),
  version: z.number().int().min(1).max(1_000_000),
}).superRefine((value, ctx) => {
  const reason = value.reason?.trim() ?? "";
  if (value.decision === "approve" && reason) ctx.addIssue({ code: "custom", path: ["reason"], message: "An approval takes no reason." });
  if (value.decision !== "approve" && !reason) ctx.addIssue({ code: "custom", path: ["reason"], message: "Give a reason so the applicant knows what to change." });
});

/** The approver accounts from PLAYER_APPROVER_EMAILS (comma-separated). Unset or empty means nobody can decide. */
export function parseApprovers(raw: string | undefined): string[] {
  const emails = (raw ?? "").split(",").map(item => item.trim().toLowerCase()).filter(item => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item));
  return [...new Set(emails)];
}

/** What the access rules need from the signed-in account. */
export type ApprovalViewer = { id: string; email: string; name: string; role: string; status: string; mustChangePassword: boolean; hubs: readonly string[] };

/** Admins and staff with the Player Management hub can open the queue and the details. */
export const canView = (user: ApprovalViewer) => user.status === "active" && !user.mustChangePassword && (user.role === "admin" || user.hubs.includes("player_management"));
export const isApprover = (user: ApprovalViewer, approvers: readonly string[]) => approvers.includes(user.email.trim().toLowerCase());
/** Only the configured approver (who can also see the queue) records decisions. */
export const canDecide = (user: ApprovalViewer, approvers: readonly string[]) => canView(user) && isApprover(user, approvers);
/** Receipts are payment proofs: admins and the approver only, not every staff member who can see the details. */
export const canViewReceipt = (user: ApprovalViewer, approvers: readonly string[]) => canView(user) && (user.role === "admin" || isApprover(user, approvers));

/** The fields of one submission as the queue and the details show it. */
export type ApprovalRow = {
  id: string; playerName: string; playerEmail: string; program: string; submittedAt: string; status: ApprovalStatus;
  /** Other submissions by the same email (earlier or later). Shown as a repeat, never merged. */
  repeatCount: number;
};

export type ApprovalFile = { name: string; size: number; type: string };

/** Review sections of the stored answers, in the order the form asked them. Guardian details only appear when the respondent is a guardian. */
export type ReviewLine = { label: string; value: string };
export type ReviewGroup = { title: string; rows: ReviewLine[] };
export function reviewGroups(answers: OnboardingAnswers): ReviewGroup[] {
  const role = RESPONDENT_ROLES.find(item => item.value === answers.respondentRole)?.label ?? answers.respondentRole;
  const groups: ReviewGroup[] = [
    { title: "Player", rows: [{ label: "First name", value: answers.firstName }, { label: "Last name", value: answers.lastName }, { label: "Player email", value: answers.playerEmail }, { label: "WhatsApp", value: whatsappNumber(answers) || answers.whatsappNational }] },
    { title: "Program and payment", rows: [{ label: "Program", value: answers.program }, { label: "Payment method", value: paymentChannelLabel(answers.paymentChannel) }, { label: "Form completed by", value: role }] },
  ];
  if (answers.respondentRole === "guardian") groups.push({ title: "Guardian details", rows: [{ label: "Guardian email", value: answers.guardianEmail }] });
  return groups;
}

/** Full name for lists and headings, from the stored answers. */
export const applicantName = (answers: Pick<OnboardingAnswers, "firstName" | "lastName">) => `${answers.firstName} ${answers.lastName}`.trim();

/** Receipt label for the file, as the form named its type ("PDF", "PNG" ...). */
export const receiptTypeLabel = (mime: string) => RECEIPT_TYPES.find(type => type.mime === mime)?.label ?? "File";
export const receiptSummary = (file: ApprovalFile) => `${receiptTypeLabel(file.type)}, ${formatBytes(file.size)}`;

/** A Content-Disposition value that shows the file inline under its own name, with an ASCII fallback for old clients. */
export function inlineDisposition(name: string): string {
  const fallback = name.replace(/[^\x20-\x7e]|["\\]/g, "_") || "receipt";
  return `inline; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name || "receipt")}`;
}
