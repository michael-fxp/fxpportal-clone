import { formatMoney } from "./closers";
import type { OnboardingAnswers } from "./onboarding";
import { applicantName } from "./player-approvals";
import { emailButton, emailLogoUrl, emailNote, emailParagraph, emailRows, escapeHtml, renderEmail } from "./email-layout";
import type { EmailRow } from "./email-layout";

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
/** The subject, HTML and text of the notification (without a recipient). Issue #337: designs 31 (new) and 32 (corrected), the staff Black Card. */
export function approvalMail(notice: ApprovalNotice): Omit<Mail, "to"> {
  const { answers } = notice, name = oneLine(applicantName(answers)) || "a player", missing = "Not given", closer = oneLine(notice.closer) || "A closer";
  const rows: EmailRow[] = [
    ["Player", oneLine(applicantName(answers)) || missing], ["Program", answers.program || missing], ["List price", formatMoney(answers.totalPrice, answers.currency) ?? missing],
    ["Amount entered", formatMoney(answers.amountPaid, answers.currency) ?? missing, true], ["Submitted by", oneLine(notice.closer) || "Unknown"],
  ];
  const url = reviewUrl(notice.baseUrl, notice.submissionId);
  const lead = notice.resubmitted ? `${closer} corrected and resent the registration for ${name}. It is waiting for your decision in Approvals.` : `${closer} submitted a registration for ${name}. It is waiting for your decision in Approvals.`;
  const parts = renderEmail({
    preheader: "Waiting for your decision in Approvals.", logoUrl: emailLogoUrl(url), label: "Approval needed", staff: true,
    headline: notice.resubmitted ? "Corrected registration to review." : "New registration to review.",
    blocks: [emailParagraph(lead), emailButton(url, APPROVAL_REVIEW_LABEL), emailRows(rows), emailNote("The amount entered is what the closer typed. Check it before you approve.")],
  });
  return { subject: oneLine(`${notice.resubmitted ? "Corrected registration" : "New registration"} to review: ${oneLine(applicantName(answers)) || "A player"}`), ...parts };
}
