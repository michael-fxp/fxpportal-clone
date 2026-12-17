import type { Mail } from "./approval-notice";
import { R3_DEFAULTS } from "./r3-settings";
import { PLAYER_TIME_WORDS, copyTimeWords } from "./letter-fields";
import { EMAIL_SUPPORT_ADDRESS, bodyLine, emailButton, emailLink, emailLogoUrl, emailNote, emailParagraph, renderEmail } from "./email-layout";

/**
 * The approval email for a new player (plan 0067, from the design of plan 0059; look: plan 0069). Pure. It carries the first name, the one-time activation link and how long it lasts,
 * a link to the Welcome PDF when there is one, and who to contact. It never carries a password and never an attachment (the PDF is a link in the body), and nothing about the player
 * beyond their first name. The text part is the same sentences in the same order, with each link after its label.
 */
/** The approval email's subject without a first name (design 06). */
export const PLAYER_INVITE_SUBJECT = "Your FUTXPERFORM login is ready";
/**
 * Issue #595 (R3 4.4): how long the link in an email works, as the email says it: until the held date (DD/MM/YYYY, 23:59 the player's time), or a number of days when no date is held.
 * `server/invite-landing.ts inviteLife` makes it from the same rule that sets the link's expiry (`lib/link-expiry.ts`).
 */
export type LinkLife = { heldUntil: string; city: string } | { days: number };
export const DEFAULT_LINK_LIFE: LinkLife = { days: R3_DEFAULTS.link_no_held_date_days };
/** The one recovery line for a player or a parent. */
export const PLAYER_RECOVERY_LINE = "If the link has expired, choose Send me a new link on the sign in page.";
/** The one recovery line for a payer (and anyone with no sign in page: a partner). */
export const PAYER_RECOVERY_LINE = `If the link has expired, email ${EMAIL_SUPPORT_ADDRESS} for a new one.`;
/** Issue #600 (R3 3.3): "23:59 your time" for the player; for a parent (`playerFirstName` given) "23:59 {player first name}'s time ({city})". */
const lifeText = (life: LinkLife, playerFirstName?: string) => "heldUntil" in life ? `until ${life.heldUntil}, 23:59 ${playerFirstName === undefined ? PLAYER_TIME_WORDS : copyTimeWords(playerFirstName, life.city)}` : `for ${life.days} days`;
/** The link line of the set-password emails (designs 01 to 04, 06 and 08, and the parent's): how long it works, what it does, and how to get a new one. */
export const setPasswordLinkLine = (life: LinkLife = DEFAULT_LINK_LIFE, playerFirstName?: string) => `This link works ${lifeText(life, playerFirstName)}. Once your password is set, it takes you to sign in. ${PLAYER_RECOVERY_LINE}`;
export const NEVER_PASSWORDS = "We never send passwords by email.";
/** The set-password email of a parent login (plan 0109, Gap 5). */
export const PARENT_INVITE_SUBJECT = "Welcome to FUTXPERFORM: set your parent login password";
export const SET_PASSWORD_BUTTON = "Set your password";
/** Issue #337 (designs 06 and 07): the approval email's button. */
export const PLAYER_INVITE_BUTTON = "Activate your portal";
/** Issue #337 (design 07): the Welcome Guide stays a link (PRD section 8), not an attachment. */
export const WELCOME_GUIDE_LABEL = "Open the Welcome Guide";
/** Issue #337 (designs 06 to 08): "Ana, your FUTXPERFORM login is ready" (approval) and "Ana, set your FUTXPERFORM password" (new flow); the name on one line. */
export const playerInviteSubject = (firstName: string, newFlow: boolean) => {
  const name = bodyLine(firstName).split(" ")[0] ?? "";
  return newFlow ? (name ? `${name}, set your FUTXPERFORM password` : "Set your FUTXPERFORM password") : (name ? `${name}, your FUTXPERFORM login is ready` : "Your FUTXPERFORM login is ready");
};

/**
 * The set-password email (plan 0067; look: issue #337). Pure. It carries the first name, the one-time link and how long it lasts, a link to the Welcome PDF when there is one, and
 * never a password or anything about the player beyond their first name.
 *
 * Three senders share it. Without `subject`: the designed player emails, design 06 (approval: no `newFlow`), 07 (approval with `welcomePdfUrl`) and 08 (`newFlow`: the new-flow
 * setup or resend, with `intro` SETUP_INVITE_INTRO). With `subject` (the parent's set-password email, plan 0109, Gap 5; the partner invitation, issue #268): not in the design, the
 * Black Card look with today's words: the intro, the button, the link-life note (`life`), who to contact (`contact`, SUPPORT_CONTACT)
 * and the safety line.
 */
export function playerInviteMail(input: { to: string; firstName: string; link: string; welcomePdfUrl?: string; contact?: string; intro?: string; life?: LinkLife; newFlow?: boolean; subject?: string; preheader?: string }): Mail {
  const name = bodyLine(input.firstName).split(" ")[0] || "";
  const button = input.newFlow ? SET_PASSWORD_BUTTON : PLAYER_INVITE_BUTTON;
  const logoUrl = emailLogoUrl(input.link);
  if (!input.subject) {
    // Issue #595 (R3 5.2): 06 keeps "your login is ready"; 08 is its own email, "set your password".
    const headline = input.newFlow ? (name ? `${name}, set your password.` : "Set your password.") : name ? `${name}, your login is ready.` : "Your login is ready.";
    const intro = input.newFlow ? (input.intro ?? "Set your password to open your Player Portal and complete your payment.")
      : `Your FUTXPERFORM registration is approved. Activate your Player Portal and choose your password.${input.welcomePdfUrl ? " Your Welcome Guide is linked below so you know what happens next." : ""}`;
    const expiry = `${setPasswordLinkLine(input.life)} ${NEVER_PASSWORDS}`;
    const blocks = [emailParagraph(intro), emailButton(input.link, button), ...(input.welcomePdfUrl ? [emailLink(input.welcomePdfUrl, WELCOME_GUIDE_LABEL)] : []), emailNote(expiry)];
    return { to: input.to, subject: playerInviteSubject(input.firstName, !!input.newFlow), ...renderEmail({ preheader: input.newFlow ? "Open your Player Portal." : "Activate your Player Portal.", logoUrl, label: "Your login", headline, blocks }) };
  }
  const contact = bodyLine(input.contact ?? "");
  const intro = input.intro ?? "Your FUTXPERFORM registration is approved. Activate your Player Portal and choose your own password.";
  const expiry = `This link works ${lifeText(input.life ?? DEFAULT_LINK_LIFE)}. ${PAYER_RECOVERY_LINE}`;
  // No "Reply to the team" fallback: replies are not known to reach a monitored inbox (spec 6.4). Without a contact the footer's onboarding address is the only line.
  const help = contact ? `Questions? Contact us: ${contact}` : "";
  const never = "We never email passwords. If you did not expect this message, you can ignore it.";
  return { to: input.to, subject: input.subject, ...renderEmail({
    preheader: input.preheader ?? "Set your password to open your Player Portal.", logoUrl, headline: name ? `${name}, your FUTXPERFORM login is ready.` : "Your FUTXPERFORM login is ready.",
    blocks: [emailParagraph(`Hi ${name || "there"},`), emailParagraph(intro), emailButton(input.link, input.newFlow ? SET_PASSWORD_BUTTON : "Activate portal"), ...(input.welcomePdfUrl ? [emailLink(input.welcomePdfUrl, "Welcome guide (PDF)")] : []), emailNote(expiry), ...(help ? [emailNote(help)] : []), emailNote(never)],
  }) };
}

/** Issue #589 (R3 6.1), issue #595 (R3 4.4): the small print of the parent's set-password email. */
export const parentInviteNote = (life: LinkLife = DEFAULT_LINK_LIFE, playerFirstName = "") => `${setPasswordLinkLine(life, playerFirstName)} ${NEVER_PASSWORDS} If you weren't expecting this email, you can ignore it.`;
/**
 * Issue #589 (R3 6.1, x-parent-set-password): the parent's own set-password email. It names the parent and the player by first name, carries no contact address and no "Hi" line,
 * and says the player's Welcome Pack is attached only when the caller attaches it (`packAttached`).
 */
export function parentInviteMail(input: { to: string; parentName: string; playerName: string; link: string; packAttached?: boolean; life?: LinkLife }): Mail {
  const first = (name: string) => bodyLine(name).split(" ")[0] ?? "";
  const parent = first(input.parentName), player = first(input.playerName), possessive = player ? `${player}'s` : "the player's";
  const body = `Set your password to follow ${possessive} program: payments, progress and each step.${input.packAttached ? ` ${possessive.charAt(0).toUpperCase()}${possessive.slice(1)} Welcome Pack is attached.` : ""}`;
  return { to: input.to, subject: PARENT_INVITE_SUBJECT, ...renderEmail({
    preheader: "Set your password to open your parent login.", logoUrl: emailLogoUrl(input.link), label: "Parent login",
    headline: parent ? `${parent}, your parent login is ready.` : "Your parent login is ready.",
    blocks: [emailParagraph(body), emailButton(input.link, SET_PASSWORD_BUTTON), emailNote(parentInviteNote(input.life, player))],
  }) };
}
