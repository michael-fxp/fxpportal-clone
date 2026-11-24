import { formatMoney } from "./closers";
import type { OnboardingAnswers } from "./onboarding";
import { applicantName } from "./player-approvals";
import { emailButton, emailLayout, emailLogoUrl, emailNote, emailParagraph, emailRows, escapeHtml } from "./email-layout";

/**
 * The email sent to the Player Approvers when a registration is submitted or resubmitted (plan 0039). Pure: no network, no database.
 * Every value that came from a person is HTML-escaped before it goes into the HTML part; the text part is plain text with no markup to escape.
 */

/** What the email says about one submission. `baseUrl` is the portal's own address (APP_URL), never taken from the request body. */
export type ApprovalNotice = { submissionId: string; answers: OnboardingAnswers; closer: string; resubmitted: boolean; baseUrl: string };
/** `attachments`: base64 files (plan 0108: the Acceptance Letter PDF). */
/**
 * One email. Issue #225: `from` overrides the mailer's sender (the Acceptance Letter goes from LETTER_MAIL_FROM) and `bcc` adds one blind copy (Jaden, LETTER_MAIL_BCC). Outside
 * production the mailer drops a BCC the recipient guard refuses (lib/mail-guard.ts).
 */
export type Mail = { to: string; subject: string; html: string; text: string; attachments?: { filename: string; content: string }[]; from?: string; bcc?: string };

export { escapeHtml };
/** A header value on one line: line breaks cannot add a header. */
const oneLine = (value: string) => value.replace(/[\r\n\u2028\u2029]+/g, " ").trim();

/** The link to the review page of a submission. */
export const reviewUrl = (baseUrl: string, submissionId: string) => new URL(`/approvals/${encodeURIComponent(submissionId)}`, baseUrl).href;

export const APPROVAL_REVIEW_LABEL = "Review registration";
/** The subject, HTML and text of the notification (without a recipient). */
export function approvalMail(notice: ApprovalNotice): Omit<Mail, "to"> {
  const { answers } = notice, name = applicantName(answers) || "A player", missing = "Not given";
  const rows: [string, string][] = [
    ["Player", name], ["Program", answers.program || missing], ["Program price", formatMoney(answers.totalPrice, answers.currency) ?? missing],
    ["Amount on the form", formatMoney(answers.amountPaid, answers.currency) ?? missing], ["Submitted by", notice.closer || "Unknown"],
  ];
  const url = reviewUrl(notice.baseUrl, notice.submissionId);
  const lead = notice.resubmitted ? "A registration was corrected and sent again. It is waiting for your decision in Approvals." : "A new registration is waiting for your decision in Approvals.";
  const verify = "The amount on the form is what the closer entered. Verify the payment before you approve.";
  const html = emailLayout({
    preheader: notice.resubmitted ? "A corrected registration is waiting for your decision." : "A new registration is waiting for your decision.",
    logoUrl: emailLogoUrl(url),
    blocks: [emailParagraph(lead), emailRows(rows), emailButton(url, APPROVAL_REVIEW_LABEL), emailNote(verify)],
  });
  const text = [lead, "", ...rows.map(([label, value]) => `${label}: ${oneLine(value)}`), "", `${APPROVAL_REVIEW_LABEL}: ${url}`, "", verify].join("\n");
  return { subject: oneLine(`${notice.resubmitted ? "Corrected registration" : "New registration"} awaiting approval: ${name}`), html, text };
}
