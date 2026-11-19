import type { Mail } from "./approval-notice";
import { bodyLine, emailButton, emailLayout, emailLogoUrl, emailNote, emailParagraph } from "./email-layout";

/** The player's two CV emails (plan 0075), on the shared look (plan 0069). Pure. Both link to the CV Upload tab (plan 0091; emails sent before it link `?tab=assets`, which opens the same tab). An admin's note is never in the mail: it stays in the portal, behind the sign-in. */
export const CV_MAIL_BUTTON = "Open my CV";
export const CV_READY_SUBJECT = "Your CV is ready to review";
export const CV_FAILED_SUBJECT = "Your CV needs a change";
export const cvTabLink = (baseUrl: string) => new URL("/player/home?step=cv", baseUrl).href;

function cvMail(input: { to: string; firstName: string; link: string; subject: string; intro: string; preheader: string }): Mail {
  const greeting = `Hi ${bodyLine(input.firstName) || "there"},`, help = "Sign in to the Player Portal to see it. Questions? Reply to the FUTXPERFORM team.";
  const html = emailLayout({ preheader: input.preheader, logoUrl: emailLogoUrl(input.link), blocks: [emailParagraph(greeting), emailParagraph(input.intro), emailButton(input.link, CV_MAIL_BUTTON), emailNote(help)] });
  return { to: input.to, subject: input.subject, html, text: [greeting, input.intro, `${CV_MAIL_BUTTON}: ${input.link}`, help].join("\n\n") };
}

/** An admin uploaded the PDF: the player approves it or asks for a change. */
export const cvReadyMail = (input: { to: string; firstName: string; baseUrl: string }) => cvMail({ ...input, link: cvTabLink(input.baseUrl), subject: CV_READY_SUBJECT, preheader: "Approve it or ask for a change.", intro: "Your CV is ready. Have a look, then approve it or ask for a change." });
/** The quick check failed: the player uploads again or uses the CV form. */
export const cvFailedMail = (input: { to: string; firstName: string; baseUrl: string }) => cvMail({ ...input, link: cvTabLink(input.baseUrl), subject: CV_FAILED_SUBJECT, preheader: "A note from the team is waiting for you.", intro: "We checked the CV you uploaded and left you a note in the portal. You can upload it again or create one with us." });
