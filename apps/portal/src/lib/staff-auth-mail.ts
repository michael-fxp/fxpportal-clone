import { emailButton, emailLogoUrl, emailNote, emailParagraph, renderEmail } from "./email-layout";

/**
 * The staff account invitation and password reset emails (plan 0069; issue #337, designs 33 and 34: the staff Black Card, no sign-off, no support line). Pure. A text part with the
 * same sentences, the link after its label. No name (the reset request has none) and never a password. The link is built by `account-auth.ts` from APP_URL only. Forgot
 * password sends the reset email to every active account, players included. The deployed portal does not send the invitation (issue #337 keeps it so).
 */
export const STAFF_INVITE_SUBJECT = "You've been invited to the FUTXPERFORM portal";
export const STAFF_RESET_SUBJECT = "Reset your FUTXPERFORM password";
/** How long the links last; `account-auth.ts` stores these as the token expiry. */
export const STAFF_INVITE_SECONDS = 7 * 86400;
export const STAFF_RESET_SECONDS = 3600;

/** `textLabel` is the label before the link in the text part: "here" keeps the words `password:` out of every mail. */
const copy = {
  invite: {
    subject: STAFF_INVITE_SUBJECT, label: "Team access", headline: "You've been invited to the portal.", button: "Activate your account", textLabel: "Activate your account", preheader: "Activate your account.",
    intro: "Activate your account to sign in to the FUTXPERFORM portal.",
    note: "This link works once and expires in 7 days. If you did not expect this message, you can ignore it.",
  },
  reset: {
    subject: STAFF_RESET_SUBJECT, label: "Password reset", headline: "Reset your password.", button: "Reset your password", textLabel: "Reset your password here", preheader: "This link expires in 1 hour.",
    intro: "Someone asked to reset the password for your FUTXPERFORM account.",
    note: "This link works once and expires in 1 hour. If you did not ask for this, ignore this email. Nothing changes until the link is used.",
  },
} as const;

export function staffAuthMail(input: { kind: "invite" | "reset"; link: string }): { subject: string; html: string; text: string } {
  const words = copy[input.kind];
  return { subject: words.subject, ...renderEmail({
    preheader: words.preheader, logoUrl: emailLogoUrl(input.link), label: words.label, headline: words.headline, staff: true,
    blocks: [emailParagraph(words.intro), emailButton(input.link, words.button, words.textLabel), emailNote(words.note)],
  }) };
}
