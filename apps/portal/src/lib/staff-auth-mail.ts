import { emailButton, emailLayout, emailLogoUrl, emailNote, emailParagraph } from "./email-layout";

/**
 * The staff account invitation and password reset emails (plan 0069). Pure. Same look as the player mails, a text part with the same sentences, the link after its label.
 * No name (the reset request has none) and never a password. The link is built by `account-auth.ts` from APP_URL only. Note: the deployed portal passes no mailer to
 * `createAccountAuth`, so these are not sent there yet.
 */
export const STAFF_INVITE_SUBJECT = "Activate your FUTXPERFORM account";
export const STAFF_RESET_SUBJECT = "Reset your FUTXPERFORM password";
/** How long the links last; `account-auth.ts` stores these as the token expiry. */
export const STAFF_INVITE_SECONDS = 7 * 86400;
export const STAFF_RESET_SECONDS = 3600;

/** `textLabel` is the label before the link in the text part: "here" keeps the words `password:` out of every mail. */
const copy = {
  invite: {
    subject: STAFF_INVITE_SUBJECT, button: "Activate account", textLabel: "Activate account", preheader: "Activate your FUTXPERFORM account.",
    intro: "You have been invited to the FUTXPERFORM portal. Activate your account to sign in.",
    expiry: "This link works once and expires in 7 days.",
    safety: "If you did not expect this message, you can ignore it.",
  },
  reset: {
    subject: STAFF_RESET_SUBJECT, button: "Reset password", textLabel: "Reset password here", preheader: "Reset your FUTXPERFORM password.",
    intro: "Someone asked to reset the password of your FUTXPERFORM account.",
    expiry: "This link works once and expires in 1 hour.",
    safety: "If you did not ask for this, you can ignore this message. Nothing changes until the link is used.",
  },
} as const;

export function staffAuthMail(input: { kind: "invite" | "reset"; link: string }): { subject: string; html: string; text: string } {
  const words = copy[input.kind];
  const html = emailLayout({
    preheader: words.preheader,
    logoUrl: emailLogoUrl(input.link),
    blocks: [emailParagraph(words.intro), emailButton(input.link, words.button), emailNote(words.expiry), emailNote(words.safety)],
  });
  const text = [words.intro, `${words.textLabel}: ${input.link}`, words.expiry, words.safety].join("\n\n");
  return { subject: words.subject, html, text };
}
