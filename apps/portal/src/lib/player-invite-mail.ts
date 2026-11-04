import { escapeHtml } from "./approval-notice";
import type { Mail } from "./approval-notice";

/**
 * The approval email for a new player (plan 0067, from the design of plan 0059). Pure. It carries the first name, the one-time activation link and how long it lasts, a link to the
 * Welcome PDF when there is one, and who to contact. It never carries a password and never an attachment (the PDF is a link in the body), and nothing about the player beyond their first name.
 */
export const PLAYER_INVITE_SUBJECT = "Welcome to Fut x Perform: activate your Player Portal";
export const INVITE_HOURS = 24;

/** `welcomePdfUrl` is the public link of the player's Welcome PDF: when given it is in the body; without it the email is the plain activation email. `contact` is the support text (SUPPORT_CONTACT). */
export function playerInviteMail(input: { to: string; firstName: string; link: string; welcomePdfUrl?: string; contact?: string }): Mail {
  const name = input.firstName.replace(/[\r\n\u2028\u2029<>]+/g, " ").trim() || "there";
  const contact = input.contact?.replace(/[\r\n\u2028\u2029<>]+/g, " ").trim() || "";
  const intro = "Your registration with Fut x Perform has been approved. Activate your Player Portal by choosing your own password.";
  const expiry = `This link works once and expires in ${INVITE_HOURS} hours. If it has expired, ask the Fut x Perform team to send you a new one.`;
  const help = contact ? `Questions? Contact us: ${contact}` : "Questions? Reply to the Fut x Perform team.";
  const never = "We never email passwords. If you did not expect this message, you can ignore it.";
  const text = [`Hi ${name},`, intro, `Activate your account: ${input.link}`, ...(input.welcomePdfUrl ? [`Your Welcome guide (PDF): ${input.welcomePdfUrl}`] : []), expiry, help, never].join("\n\n");
  const html = `<p>Hi ${escapeHtml(name)},</p><p>${escapeHtml(intro)}</p><p><a href="${escapeHtml(input.link)}">Activate your Player Portal</a></p>`
    + (input.welcomePdfUrl ? `<p><a href="${escapeHtml(input.welcomePdfUrl)}">Open your Welcome guide (PDF)</a></p>` : "")
    + `<p>${escapeHtml(expiry)}</p><p>${escapeHtml(help)}</p><p>${escapeHtml(never)}</p>`;
  return { to: input.to, subject: PLAYER_INVITE_SUBJECT, html, text };
}
