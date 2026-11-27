import type { Mail } from "./approval-notice";
import { bodyLine, brandButton, brandEmailLayout, brandLink, brandNote, brandParagraph, emailLogoUrl } from "./email-layout";

/**
 * The approval email for a new player (plan 0067, from the design of plan 0059; look: plan 0069). Pure. It carries the first name, the one-time activation link and how long it lasts,
 * a link to the Welcome PDF when there is one, and who to contact. It never carries a password and never an attachment (the PDF is a link in the body), and nothing about the player
 * beyond their first name. The text part is the same sentences in the same order, with each link after its label.
 */
export const PLAYER_INVITE_SUBJECT = "Welcome to FUTXPERFORM: activate your Player Portal";
/** Legacy (flow 1) activation links. */
export const INVITE_HOURS = 24;
/** Issue #172 (brief 4.2): new-flow links, at setup and on every resend, last 30 days, or until the offer deadline when that is later (server/invite-landing.ts). */
export const NEW_FLOW_INVITE_DAYS = 30;
export const NEW_FLOW_INVITE_HOURS = NEW_FLOW_INVITE_DAYS * 24;
/** The new-flow expiry note of the set-password emails. */
export const NEW_FLOW_EXPIRY_NOTE = `This link stays valid for ${NEW_FLOW_INVITE_DAYS} days. Once your password is set, it opens sign-in. If it has expired, select Send me a new link on the sign-in page.`;
/** The set-password email of a parent login (plan 0109, Gap 5). */
export const PARENT_INVITE_SUBJECT = "Welcome to FUTXPERFORM: set your parent login password";
export const SET_PASSWORD_BUTTON = "Set your password";
export const PLAYER_INVITE_BUTTON = "Activate portal";
export const WELCOME_GUIDE_LABEL = "Welcome guide (PDF)";

/** `welcomePdfUrl` is the public link of the player's Welcome PDF: when given it is in the body; without it the email is the plain activation email. `contact` is the support text (SUPPORT_CONTACT). */
/** `intro` replaces the approval sentence (plan 0108: a new-flow account is made at setup, before any payment; setup and Resend invite both pass SETUP_INVITE_INTRO for a new-flow player). */
/**
 * Plan 0109: `hours` is how long the link lasts (24 legacy, 30 days new flow). `newFlow` points an expired link to "Send me a new link" on the sign-in page and labels the button "Set your
 * password"; `subject` replaces the subject (the parent's own email).
 */
/** Issue #177: the brand template (first-name headline, the intro as its line, one gold button); `whatsappUrl` is the footer's WhatsApp support link (SUPPORT_WHATSAPP). */
/** Issue #307: `packNote` is a line about an attached Welcome Pack (the parent's set-password email after Funds received); the caller attaches the file. */
/** `preheader` and `expiry` (issue #268): the partner invitation's own preview line and link-life note. Without them the player wording stays. */
export function playerInviteMail(input: { to: string; firstName: string; link: string; welcomePdfUrl?: string; contact?: string; intro?: string; hours?: number; newFlow?: boolean; subject?: string; whatsappUrl?: string; packNote?: string; preheader?: string; expiry?: string }): Mail {
  const name = bodyLine(input.firstName) || "there";
  const contact = bodyLine(input.contact ?? "");
  const greeting = `Hi ${name},`;
  const intro = input.intro ?? "Your FUTXPERFORM registration is approved. Activate your Player Portal and choose your own password.";
  const expiry = input.expiry ?? (input.newFlow
    ? NEW_FLOW_EXPIRY_NOTE
    : `This link works once and expires in ${input.hours ?? INVITE_HOURS} hours. If it has expired, ask the FUTXPERFORM team for a new one.`);
  const button = input.newFlow ? SET_PASSWORD_BUTTON : PLAYER_INVITE_BUTTON;
  const help = contact ? `Questions? Contact us: ${contact}` : "Questions? Reply to the FUTXPERFORM team.";
  const never = "We never email passwords. If you did not expect this message, you can ignore it.";
  const html = brandEmailLayout({
    preheader: input.preheader ?? (input.intro ? "Set your password to open your Player Portal." : "Your registration is approved. Activate your Player Portal."),
    logoUrl: emailLogoUrl(input.link), headline: name === "there" ? "Your FUTXPERFORM login is ready." : `${name}, your FUTXPERFORM login is ready.`, line: intro, whatsappUrl: input.whatsappUrl,
    blocks: [
      brandButton(input.link, button),
      ...(input.welcomePdfUrl ? [brandLink(input.welcomePdfUrl, WELCOME_GUIDE_LABEL)] : []),
      ...(input.packNote ? [brandParagraph(input.packNote)] : []),
      brandNote(expiry), brandNote(help), brandNote(never),
    ],
  });
  const text = [greeting, intro, `${button}: ${input.link}`, ...(input.welcomePdfUrl ? [`${WELCOME_GUIDE_LABEL}: ${input.welcomePdfUrl}`] : []), ...(input.packNote ? [input.packNote] : []), expiry, help, never].join("\n\n");
  return { to: input.to, subject: input.subject ?? PLAYER_INVITE_SUBJECT, html, text };
}
