import { formatMoney } from "./closers";
import type { OnboardingAnswers } from "./onboarding";
import { applicantName } from "./player-approvals";

/**
 * The email sent to the Player Approvers when a registration is submitted or resubmitted (plan 0039). Pure: no network, no database.
 * Every value that came from a person is HTML-escaped before it goes into the HTML part; the text part is plain text with no markup to escape.
 */

/** What the email says about one submission. `baseUrl` is the portal's own address (APP_URL), never taken from the request body. */
export type ApprovalNotice = { submissionId: string; answers: OnboardingAnswers; closer: string; resubmitted: boolean; baseUrl: string };
export type Mail = { to: string; subject: string; html: string; text: string };

/** Escapes the five characters that matter in HTML text and in a double-quoted attribute. */
export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ?? character);
/** A header value on one line: line breaks cannot add a header. */
const oneLine = (value: string) => value.replace(/[\r\n\u2028\u2029]+/g, " ").trim();

/** The link to the review page of a submission. */
export const reviewUrl = (baseUrl: string, submissionId: string) => new URL(`/player-approvals/${encodeURIComponent(submissionId)}`, baseUrl).href;

/** The subject, HTML and text of the notification (without a recipient). */
export function approvalMail(notice: ApprovalNotice): Omit<Mail, "to"> {
  const { answers } = notice, name = applicantName(answers) || "A player", missing = "Not given";
  const rows: [string, string][] = [
    ["Player", name], ["Program", answers.program || missing], ["Program price", formatMoney(answers.totalPrice, answers.currency) ?? missing],
    ["Amount reported (not verified)", formatMoney(answers.amountPaid, answers.currency) ?? missing], ["Submitted by", notice.closer || "Unknown"],
  ];
  const url = reviewUrl(notice.baseUrl, notice.submissionId);
  const lead = notice.resubmitted ? "A registration was corrected and sent again. It is waiting for your decision in Player Approvals." : "A new registration is waiting for your decision in Player Approvals.";
  const html = `<p>${escapeHtml(lead)}</p><table cellpadding="4" cellspacing="0">${rows.map(([label, value]) => `<tr><th align="left">${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`).join("")}</table>`
    + `<p><a href="${escapeHtml(url)}">Review the registration</a></p><p>The amount reported is what the closer entered. Verify the actual payment before you approve.</p>`;
  const text = [lead, "", ...rows.map(([label, value]) => `${label}: ${oneLine(value)}`), "", `Review the registration: ${url}`, "", "The amount reported is what the closer entered. Verify the actual payment before you approve."].join("\n");
  return { subject: oneLine(`${notice.resubmitted ? "Corrected registration" : "New registration"} awaiting approval: ${name}`), html, text };
}
