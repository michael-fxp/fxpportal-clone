import { can } from "./permissions";
import { withSign } from "./payment-plan";
import { longDateTime } from "./dates";
import { z } from "zod";
import { canUseCloserDashboard } from "./hubs";
import { RESPONDENT_ROLES, paymentPlanLabel, whatsappNumber, withDefaults } from "./onboarding";
import { RECEIPT_TYPES, formatBytes } from "./receipt";
import type { OnboardingAnswers } from "./onboarding";
import { dayText, formatMinor, parseMinor } from "./payments";
import type { PaymentsDetail } from "./payments";
import type { DecisionItem, StatusTone } from "@fxp/design-system";

/**
 * Approvals: the review queue for public onboarding submissions. Shared by the API and the pages, so it is pure (no server APIs, no React).
 * A submission is pending_review until the approver records a decision; approved is final, and a corrected form is a new submission.
 * Since plan 0067 a submission starts as awaiting_payment (the form is saved, no receipt yet) and becomes pending_review when the player uploads their receipt from the
 * payment link. awaiting_payment has its own tab in the queue, is not counted in the sidebar badge, and cannot be decided (the server answers 409).
 */

export const APPROVAL_STATUSES = ["pending_review", "awaiting_payment", "approved", "changes_requested", "rejected"] as const;
export type ApprovalStatus = typeof APPROVAL_STATUSES[number];
/** The statuses a decision can move a submission to (the other two are not outcomes of a decision). */
export type DecidedStatus = Exclude<ApprovalStatus, "pending_review" | "awaiting_payment">;

/**
 * Issue #85: the `rejected` status is shown as On hold (the stored value stays `rejected`). An on-hold registration is anonymised after 180 days (on-hold-purge.ts).
 */
/**
 * The new payment flow's own statuses (plan 0108; `awaiting_payment` and `rejected` are shared with the old flow). Lists that show registrations of both flows label them too.
 */
export const NEW_FLOW_STATUSES = ["proof_uploaded", "card_requested", "card_link_sent", "funds_received"] as const;
export type NewFlowStatus = typeof NEW_FLOW_STATUSES[number];
/** Any stored registration status, old or new flow. */
export type RegistrationStatus = ApprovalStatus | NewFlowStatus;
export const NEW_FLOW_LABEL: Record<NewFlowStatus, string> = { proof_uploaded: "Proof uploaded", card_requested: "Card requested", card_link_sent: "Card link sent", funds_received: "Funds received" };

/**
 * Review item 8: the new-flow registrations a funds reviewer has to act on, as one queue tab: a first proof (Proof uploaded), or a second split payment proof that is not recorded yet.
 * Its rows open the payment plan review at /approvals/[id].
 */
export const PAYMENTS_TO_CHECK = "payments_to_check";
export const APPROVAL_VIEW_VALUES = [...APPROVAL_STATUSES, PAYMENTS_TO_CHECK] as const;
export type ApprovalView = typeof APPROVAL_VIEW_VALUES[number];

/** Tab labels, in the order the queue shows them. `status` is the badge text a person reads (the stored value stays `pending_review`, plan 0039). */
export const APPROVAL_VIEWS: readonly { value: ApprovalView; label: string; status: string }[] = [
  { value: "pending_review", label: "Pending", status: "Pending Approval" },
  { value: "awaiting_payment", label: "Awaiting payment", status: "Awaiting payment" },
  { value: PAYMENTS_TO_CHECK, label: "Payments to check", status: "Payments to check" },
  { value: "approved", label: "Approved", status: "Approved" },
  { value: "changes_requested", label: "Changes requested", status: "Changes requested" },
  { value: "rejected", label: "On hold", status: "On hold" },
];
export const approvalStatusLabel = (status: string) => APPROVAL_VIEWS.find(view => view.value === status && view.value !== PAYMENTS_TO_CHECK)?.status ?? NEW_FLOW_LABEL[status as NewFlowStatus] ?? status;
/** The badge colour of each status. */
export const APPROVAL_TONE: Record<RegistrationStatus, StatusTone> = {
  awaiting_payment: "neutral", pending_review: "warning", approved: "success", changes_requested: "info", rejected: "neutral",
  proof_uploaded: "warning", card_requested: "info", card_link_sent: "info", funds_received: "success",
};
/** Date and time in the viewer's locale and zone. */
export const submittedText = (iso: string) => longDateTime(iso);

/** Decisions the approver can record, the status each one moves the submission to, and the words used for them. */
export const DECISIONS = ["approve", "request_changes", "reject"] as const;
export type Decision = typeof DECISIONS[number];
export const DECISION_STATUS: Record<Decision, DecidedStatus> = { approve: "approved", request_changes: "changes_requested", reject: "rejected" };
export const DECISION_LABEL: Record<Decision, string> = { approve: "Approve", request_changes: "Request changes", reject: "Put on hold" };
/** Reasons for rejecting and for change requests (the same limit as a pause reason). */
export const REASON_MAX = 1000;

/** The tick an approval needs (plan 0039): the approver checked the actual payment, not only the receipt. */
export const PAYMENT_CHECK_LABEL = "I verified the actual payment (not only the receipt)";
export const PAYMENT_CHECK_REQUIRED = "Tick that you verified the actual payment before approving.";

/**
 * The body of a decision. `version` is the submission version the approver was looking at (a stale view gets a 409). An approval must carry
 * `paymentCheck: true` (plan 0039); a rejection or change request takes a reason and no tick.
 */
export const decisionSchema = z.strictObject({
  decision: z.enum(DECISIONS),
  reason: z.string().max(REASON_MAX, `Keep the reason under ${REASON_MAX} characters.`).optional(),
  version: z.number().int().min(1).max(1_000_000),
  paymentCheck: z.boolean().optional(),
}).superRefine((value, ctx) => {
  const reason = value.reason?.trim() ?? "";
  if (value.decision === "approve" && reason) ctx.addIssue({ code: "custom", path: ["reason"], message: "An approval takes no reason." });
  if (value.decision !== "approve" && !reason) ctx.addIssue({ code: "custom", path: ["reason"], message: "Give a reason so the applicant knows what to change." });
  if (value.decision === "approve" && value.paymentCheck !== true) ctx.addIssue({ code: "custom", path: ["paymentCheck"], message: PAYMENT_CHECK_REQUIRED });
  if (value.decision !== "approve" && value.paymentCheck !== undefined) ctx.addIssue({ code: "custom", path: ["paymentCheck"], message: "Only an approval records a payment check." });
});

/** What the access rules need from the signed-in account. `isPlayerApprover` is read from the database on every request. */
export type ApprovalViewer = { id: string; email: string; name: string; role: string; status: string; mustChangePassword: boolean; hubs: readonly string[]; isPlayerApprover: boolean };

export type PlayerApprover = { name: string; ready: boolean };

/** Names and availability come from current user records, separately from the submission's status. */
export function playerApproverStatus(approvers: readonly PlayerApprover[]): { tone: "info" | "success" | "error"; message: string } {
  if (!approvers.length) return { tone: "error", message: "No active Player Approver is assigned. An admin can designate one in User Details." };
  const ready = approvers.filter(user => user.ready), waiting = approvers.filter(user => !user.ready);
  const names = (users: readonly PlayerApprover[]) => users.map(user => user.name).join(", ");
  const waitingMessage = waiting.length ? `${names(waiting)} ${waiting.length === 1 ? "needs" : "need"} to finish account setup before reviewing submissions.` : "";
  if (!ready.length) return { tone: "info", message: `Player ${approvers.length === 1 ? "Approver" : "Approvers"}: ${names(approvers)}. ${waitingMessage}` };
  return { tone: "success", message: `Player ${ready.length === 1 ? "Approver" : "Approvers"}: ${names(ready)}. Can approve, reject or request changes.${waitingMessage ? ` ${waitingMessage}` : ""}` };
}

/** Only active admins decide, verify, see the pending badge and manage users (Players is not a hub). The queue itself is wider: see `canViewApprovals`. */
export const canView = (user: ApprovalViewer) => user.status === "active" && !user.mustChangePassword && can(user, "registrations.all");
/**
 * Who may open the queue, the review page and the receipt (plan 0053): an active admin, or an active closer past the default password (the Closer Dashboard's rule).
 * A closer is read only and limited to their own submissions: the server adds the owner filter to every query for anyone who is not an admin.
 */
export const canViewApprovals = (user: ApprovalViewer) => user.status === "active" && !user.mustChangePassword && canUseCloserDashboard(user.role);
/** Only an active admin with the Player Approver flag records decisions. Approvers are always admins (the flag is cleared when an account stops being one). */
export const canDecide = (user: ApprovalViewer) => canView(user) && can(user, "approvals.decide");
/** Receipts are payment proofs: admins, and a closer for the submissions they onboarded (the owner filter makes it their own). */
export const canViewReceipt = (user: ApprovalViewer) => canViewApprovals(user);

/** Why an account cannot hold the Player Approver flag, or undefined when it can. Only an active admin can. */
export function approverIneligibility(account: { role: string; status: string }): string | undefined {
  if (!can({ role: account.role, isPlayerApprover: true }, "approvals.decide")) return "Only an admin can be a Player Approver.";
  if (account.status !== "active") return "Only an active admin can be a Player Approver.";
  return undefined;
}
/** Refusal when removing the flag would leave no active approver. */
export const FINAL_APPROVER_MESSAGE = "Designate another Player Approver before removing this one.";

/** The fields of one submission as the queue shows it. Amounts are decimal strings in the major unit ("1200" or "1200.50"), blank when not given; show them with `formatMoney`. */
export type ApprovalRow = {
  id: string; playerName: string; playerEmail: string; program: string; submittedAt: string; status: RegistrationStatus;
  /** Other submissions by the same email (earlier or later). Shown as a repeat, never merged. */
  repeatCount: number;
  currency: string;
  /** Program price: from the payments ledger (plan 0037), else as typed on the form. */
  totalPrice: string;
  /** Amount reported as paid, verified or not, including the balance a receipt upload reported (plan 0079): from the ledger, else as typed. */
  amountReported: string;
  /** Full, Split or Custom as stored ("full", "split", "custom"), blank when not given. */
  paymentPlan: string;
  /** The stored receipt's type and size when there is one and the viewer may open it (admins, and a closer for their own), else null. The file name and the storage key stay out of the list. */
  receipt: Pick<ApprovalFile, "type" | "size"> | null;
  /** Sent to a closer only (plan 0053): the submission was sent back for changes, is theirs and has not been replaced, so the menu offers Edit and resubmit. */
  canResubmit?: boolean;
};

export type ApprovalFile = { name: string; size: number; type: string };

/**
 * Review sections of the stored answers, in the order the form asked them. Guardian details only appear when the respondent is a guardian.
 * Submissions from before plan 0025 have no payment details; their rows show as not given.
 */
export type ReviewLine = { label: string; value: string; /** Show the value as a figure. */ figure?: boolean };
export type ReviewGroup = { title: string; rows: ReviewLine[] };
export function reviewGroups(stored: Partial<OnboardingAnswers>, ledger?: { priceMinor: number; currency: string }): ReviewGroup[] {
  const answers = withDefaults(stored);
  // After an admin's price edit (plan 0049) the answers still say what the closer entered; the sheet then shows both, so it does not contradict the Payments card.
  const edited = ledger !== undefined && ledger.priceMinor > 0 && (ledger.priceMinor !== parseMinor(answers.totalPrice) || ledger.currency !== answers.currency);
  const role = RESPONDENT_ROLES.find(item => item.value === answers.respondentRole)?.label ?? answers.respondentRole;
  const money = (value: string) => { const minor = value ? parseMinor(value) : undefined; return !value ? "" : minor !== undefined && answers.currency ? withSign(minor / 100, answers.currency) : [answers.currency, value].filter(Boolean).join(" "); };
  const groups: ReviewGroup[] = [
    { title: "Player", rows: [{ label: "First name", value: answers.firstName }, { label: "Last name", value: answers.lastName }, { label: "Player email", value: answers.playerEmail }, { label: "WhatsApp", value: whatsappNumber(answers) || answers.whatsappNational }] },
    { title: "Program and payment", rows: [{ label: "Program", value: answers.program }, { label: "Form completed by", value: role }] },
    { title: "Payment details", rows: [
      { label: "Payment plan", value: paymentPlanLabel(answers.paymentPlan) }, { label: "Currency", value: answers.currency }, { label: edited ? "Total program price (as entered)" : "Total program price", value: money(answers.totalPrice) },
      ...(edited ? [{ label: "Total program price (current)", value: formatMinor(ledger.priceMinor, ledger.currency) }] : []), { label: "Amount paid", value: money(answers.amountPaid) }, { label: "Payment date", value: answers.paymentDate }, { label: "Additional notes", value: answers.paymentNotes },
    ] },
  ];
  if (answers.respondentRole === "guardian") groups.push({ title: "Guardian details", rows: [{ label: "Parent name", value: answers.parentName }, { label: "Parent email", value: answers.guardianEmail }] });
  return groups;
}

type GroupRows = { title: string; rows: { label: string; value: string }[] };
/** The Player group's email and WhatsApp number, for the profile band of the review page (plan 0080). */
export function playerContact(groups: readonly GroupRows[]) {
  const rows = groups.find(group => group.title === "Player")?.rows ?? [], value = (label: string) => rows.find(row => row.label === label)?.value ?? "";
  return { email: value("Player email"), whatsapp: value("WhatsApp") };
}
/**
 * The pathway line of the review page's header (plan 0088), from the submission's program answer: a window program shows its pathway, VSL has no window and shows its own name.
 * No program answer: no line. Nothing here reads the player's GHL or D1 profile.
 */
export function programPathway(groups: readonly GroupRows[]): string {
  const program = groups.find(group => group.title === "Program and payment")?.rows.find(row => row.label === "Program")?.value ?? "";
  return program === "Single Window" ? "1-Window Pathway" : program === "Double Window" ? "2-Window Pathway" : program;
}
/** What the review page's Application card lists: the Player group moves to the profile band (plan 0080). The API and the closer's page keep it. */
export const applicationGroups = <Group extends { title: string }>(groups: readonly Group[]) => groups.filter(group => group.title !== "Player");
/** Issue #543: the Application card's shorter labels for the form's rows; any other row keeps its label. */
const FIELD_LABEL: Record<string, string> = {
  "Total program price": "Program price", "Total program price (as entered)": "Program price (as entered)", "Total program price (current)": "Program price (current)",
  "Payment date": "Paid on", "Additional notes": "Notes",
};
/** Issue #543: the order of the Application grid: the money first, then who filled in the form and the guardian. */
const FIELD_ORDER = ["Program", "Payment plan", "Total program price", "Total program price (as entered)", "Total program price (current)", "Amount paid", "Payment date", "Additional notes", "Form completed by", "Parent name", "Parent email"];
/**
 * Issue #543: the Application card's grid, from the review groups less the Player group: Program, Payment plan, Program price (with its currency), Amount paid, Paid on and Notes,
 * then Form completed by and the guardian. The Currency row is left out because every price already carries it. Money and dates are figures.
 */
export function applicationFields(groups: readonly GroupRows[]): { label: string; value: string; figure: boolean }[] {
  const rows = applicationGroups(groups).flatMap(group => group.rows).filter(row => row.label !== "Currency");
  const rank = (label: string) => { const at = FIELD_ORDER.indexOf(label); return at < 0 ? FIELD_ORDER.length : at; };
  return [...rows].sort((a, b) => rank(a.label) - rank(b.label)).map(row => ({ label: FIELD_LABEL[row.label] ?? row.label, value: row.value, figure: isFigureLine(row.label) && row.value !== "" }));
}
/** The rows of the review sections that hold a phone number, an amount or a date, for a page that shows figures in the monospace style. Names, emails and notes are never figures. */
export const isFigureLine = (label: string) => /^(WhatsApp|Total program price|Amount paid|Payment date)/.test(label);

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

/** The same as `inlineDisposition`, as a download (plan 0113: Download of a CV for admins and players). */
export function attachmentDisposition(name: string): string {
  return inlineDisposition(name).replace(/^inline;/, "attachment;");
}

/** What each decision is called once recorded, in the history. */
const RECORDED: Record<ApprovalStatus, string> = { awaiting_payment: "Awaiting payment", pending_review: "Submitted", approved: "Approved", changes_requested: "Changes requested", rejected: "On hold" };
/** A recorded decision as the approval API sends it. `paymentCheck` is true when the approver ticked that they verified the actual payment (plan 0039); null for older decisions and for rejections and change requests. */
export type ApprovalDecisionRecord = { id: string; decision: ApprovalStatus; fromStatus: string; reason: string | null; actorName: string; decidedAt: string; paymentCheck: true | null };

/**
 * Activity history of an approval page (plan 0079): decisions, payment events, price changes and receipt uploads, newest first, each with date and time in the viewer's zone.
 * Reversing a verified payment posts two reversals but is one event, a form amount with its automatic verification is one event, and a correction's price reversal is not an event. `readOnly` is a closer's view: payment events show no
 * actor, so the masked "Approver" cannot be read through them. `payments` is null until the Payments section has loaded; the decisions show regardless.
 */
export function approvalActivity(input: { decisions: readonly ApprovalDecisionRecord[]; payments: PaymentsDetail | null; readOnly: boolean }): DecisionItem[] {
  const { decisions, payments, readOnly } = input;
  const events: (DecisionItem & { at: string })[] = decisions.map(item => ({
    id: item.id, at: item.decidedAt, title: RECORDED[item.decision], tone: APPROVAL_TONE[item.decision], reason: item.reason ?? undefined,
    meta: `${item.actorName} · ${submittedText(item.decidedAt)}${item.paymentCheck ? " · Payment verified by approver" : ""}`, figures: [submittedText(item.decidedAt)],
  }));
  if (payments) {
    const money = (minor: number) => formatMinor(minor, payments.currency);
    for (const row of payments.entries) {
      // "Player" names no account, so a closer may read it too.
      const actor = row.source === "link" ? row.enteredBy : readOnly ? "" : row.enteredBy;
      const event = (title: string, tone: StatusTone, reason: string, extra?: string) => events.push({
        id: row.entryId, at: row.createdAt, title, tone, reason: reason || undefined, meta: [actor, submittedText(row.createdAt), extra ?? ""].filter(Boolean).join(" · "),
        figures: [submittedText(row.createdAt), money(row.amountMinor), ...(row.previousMinor !== undefined ? [money(row.previousMinor)] : []), ...(extra && row.paidOn ? [dayText(row.paidOn)] : [])],
      });
      const paid = row.paidOn ? `Paid ${dayText(row.paidOn)}` : undefined;
      if (row.kind === "payment" && row.source === "form") event(`Payment of ${money(row.amountMinor)} entered on the form, counted as verified`, "success", row.note, paid);
      else if (row.kind === "payment" && row.source === "link") event(`Payment of ${money(row.amountMinor)} reported by payment link`, "info", row.note, paid);
      else if (row.kind === "payment") event(`Payment of ${money(row.amountMinor)} reported`, "info", row.note, paid);
      // The form's verification is part of the event above: no one verified anything separately.
      else if (row.kind === "verification" && row.source === "form") continue;
      else if (row.kind === "verification") event(`Payment of ${money(row.amountMinor)} verified`, "success", row.note);
      else if (row.kind === "price_change") event(`Price changed from ${money(row.previousMinor ?? 0)} to ${money(row.amountMinor)}`, "neutral", row.note);
      else if (row.reverses === "payment") event(`Payment of ${money(row.amountMinor)} reversed`, "danger", row.note);
    }
    payments.uploads.forEach((upload, index) => events.push({ id: `upload-${index}`, at: upload.at, title: "Player uploaded a payment receipt", tone: "info", meta: `Player · ${submittedText(upload.at)}`, figures: [submittedText(upload.at)] }));
  }
  // Newest first. Events recorded at the same moment keep their reverse order, so the later one in the ledger stays on top.
  return events.reverse().sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
