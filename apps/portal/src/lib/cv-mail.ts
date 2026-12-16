import type { Mail } from "./approval-notice";
import { bodyLine, emailButton, emailLogoUrl, emailNote, emailParagraph, renderEmail } from "./email-layout";

/**
 * The player's two CV emails (plan 0075), on the Black Card look (issue #337). Pure. Both link to the CV Upload tab (plan 0091; emails sent before it link `?tab=assets`, which opens
 * the same tab). An admin's note is never in the mail: it stays in the portal, behind the sign-in. CV ready is design 19; CV needs a change is not in the design (today's words).
 */
export const CV_MAIL_BUTTON = "Open my CV";
export const CV_READY_BUTTON = "Check your CV";
export const CV_READY_SUBJECT = "Your FXP CV is ready to check";
export const CV_FAILED_SUBJECT = "Your CV needs a change";
/** Design 20 (issue #337, PR C). */
export const CV_APPROVED_SUBJECT = "Your FXP CV is approved";
export const CV_APPROVED_BUTTON = "View your CV";
export const cvTabLink = (baseUrl: string) => new URL("/player/home?step=cv", baseUrl).href;
const first = (name: string) => bodyLine(name).split(" ")[0] ?? "";

/** An admin uploaded the PDF: the player approves it or asks for a change (design 19: "Ana, your FXP CV is ready to check"). */
export function cvReadyMail(input: { to: string; firstName: string; baseUrl: string }): Mail {
  const link = cvTabLink(input.baseUrl), name = first(input.firstName);
  return { to: input.to, subject: name ? `${name}, your FXP CV is ready to check` : CV_READY_SUBJECT, ...renderEmail({
    preheader: "Check every detail before we approve it.", logoUrl: emailLogoUrl(link), label: "Your CV", headline: name ? `${name}, your CV is ready to check.` : "Your CV is ready to check.",
    blocks: [emailParagraph("Your FXP CV is ready. Check every detail, your clubs, years, positions and height, then approve it or ask for a change in your portal."), emailButton(link, CV_READY_BUTTON)],
  }) };
}
/**
 * Design 20, CV approved: an admin approved the CV (Senior Developer decision 4), sent only after funds are confirmed (server/cv.ts). Design wording; the button opens the CV tab.
 */
/** Issue #598 (R3.1 spec 4.7): the line for a player whose plan is not fully paid, in place of the standard one. */
export const CV_APPROVED_CLUBS_LINE = "Once your highlight video is approved too, we start presenting you to clubs.";
export const CV_APPROVED_CLUBS_LINE_UNPAID = "Once your highlight video is approved and your program is fully paid, we start presenting you to clubs.";
export function cvApprovedMail(input: { to: string; baseUrl: string; /** The plan is not fully paid (split or Custom with a payment to come): the "fully paid" line. */ notFullyPaid?: boolean }): Mail {
  const link = cvTabLink(input.baseUrl);
  return { to: input.to, subject: CV_APPROVED_SUBJECT, ...renderEmail({
    preheader: "One step done.", logoUrl: emailLogoUrl(link), label: "Your CV", headline: "Your CV is approved.",
    blocks: [emailParagraph(`Your FXP CV is approved and saved to your profile. ${input.notFullyPaid ? CV_APPROVED_CLUBS_LINE_UNPAID : CV_APPROVED_CLUBS_LINE}`), emailButton(link, CV_APPROVED_BUTTON)],
  }) };
}
/** Issue #490: staff replaced a live player's approved CV after their update request. The button opens Me, where Download CV and Share card are. */
export const CV_UPDATED_SUBJECT = "Your CV was updated";
export const CV_UPDATED_BUTTON = "View my profile";
export function cvUpdatedMail(input: { to: string; baseUrl: string }): Mail {
  const link = new URL("/player/profile", input.baseUrl).href;
  return { to: input.to, subject: CV_UPDATED_SUBJECT, ...renderEmail({
    preheader: "Your updated CV is live.", logoUrl: emailLogoUrl(link), label: "Your CV", headline: "Your CV was updated.",
    blocks: [emailParagraph("We made the changes you asked for. Your updated FXP CV is now the one clubs and partners see, and Download CV and Share card on your profile show it."), emailButton(link, CV_UPDATED_BUTTON)],
  }) };
}
/** The quick check failed: the player uploads again or uses the CV form. */
export function cvFailedMail(input: { to: string; firstName: string; baseUrl: string }): Mail {
  const link = cvTabLink(input.baseUrl), help = "Sign in to the Player Portal to see it. Questions? Reply to the FUTXPERFORM team.";
  return { to: input.to, subject: CV_FAILED_SUBJECT, ...renderEmail({
    preheader: "A note from the team is waiting for you.", logoUrl: emailLogoUrl(link), headline: CV_FAILED_SUBJECT,
    blocks: [emailParagraph(`Hi ${bodyLine(input.firstName) || "there"},`), emailParagraph("We checked the CV you uploaded and left you a note in the portal. You can upload it again or create one with us."), emailButton(link, CV_MAIL_BUTTON), emailNote(help)],
  }) };
}
