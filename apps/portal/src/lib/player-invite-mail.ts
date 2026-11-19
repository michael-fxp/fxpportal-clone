import type { Mail } from "./approval-notice";
import { bodyLine, emailButton, emailLayout, emailLink, emailLogoUrl, emailNote, emailParagraph } from "./email-layout";

/**
 * The approval email for a new player (plan 0067, from the design of plan 0059; look: plan 0069). Pure. It carries the first name, the one-time activation link and how long it lasts,
 * a link to the Welcome PDF when there is one, and who to contact. It never carries a password and never an attachment (the PDF is a link in the body), and nothing about the player
 * beyond their first name. The text part is the same sentences in the same order, with each link after its label.
 */
export const PLAYER_INVITE_SUBJECT = "Welcome to FUTXPERFORM: activate your Player Portal";
export const INVITE_HOURS = 24;
export const PLAYER_INVITE_BUTTON = "Activate portal";
export const WELCOME_GUIDE_LABEL = "Welcome guide (PDF)";

/** `welcomePdfUrl` is the public link of the player's Welcome PDF: when given it is in the body; without it the email is the plain activation email. `contact` is the support text (SUPPORT_CONTACT). */
/** `intro` replaces the approval sentence (plan 0108: a new-flow account is made at setup, before any payment; setup and Resend invite both pass SETUP_INVITE_INTRO for a new-flow player). */
export function playerInviteMail(input: { to: string; firstName: string; link: string; welcomePdfUrl?: string; contact?: string; intro?: string }): Mail {
  const name = bodyLine(input.firstName) || "there";
  const contact = bodyLine(input.contact ?? "");
  const greeting = `Hi ${name},`;
  const intro = input.intro ?? "Your FUTXPERFORM registration is approved. Activate your Player Portal and choose your own password.";
  const expiry = `This link works once and expires in ${INVITE_HOURS} hours. If it has expired, ask the FUTXPERFORM team for a new one.`;
  const help = contact ? `Questions? Contact us: ${contact}` : "Questions? Reply to the FUTXPERFORM team.";
  const never = "We never email passwords. If you did not expect this message, you can ignore it.";
  const html = emailLayout({
    preheader: input.intro ? "Set your password to open your Player Portal." : "Your registration is approved. Activate your Player Portal.",
    logoUrl: emailLogoUrl(input.link),
    blocks: [
      emailParagraph(greeting), emailParagraph(intro), emailButton(input.link, PLAYER_INVITE_BUTTON),
      ...(input.welcomePdfUrl ? [emailLink(input.welcomePdfUrl, WELCOME_GUIDE_LABEL)] : []),
      emailNote(expiry), emailNote(help), emailNote(never),
    ],
  });
  const text = [greeting, intro, `${PLAYER_INVITE_BUTTON}: ${input.link}`, ...(input.welcomePdfUrl ? [`${WELCOME_GUIDE_LABEL}: ${input.welcomePdfUrl}`] : []), expiry, help, never].join("\n\n");
  return { to: input.to, subject: PLAYER_INVITE_SUBJECT, html, text };
}
