import { emailButton, emailLink, emailLogoUrl, emailNote, emailParagraph, renderEmail } from "./email-layout";
import { CODE_TTL_MINUTES, LAUNCH_PATH, MAX_ATTEMPTS } from "./launch";

/** Issue #478: the three /launch emails (Black Card). Pure. A code is only ever in the code email, never in a log. */
type Mail = { subject: string; html: string; text: string };
export const CODE_SUBJECT = "Your FUTXPERFORM activation code";
export const ACTIVE_SUBJECT = "You already have a FUTXPERFORM portal account";
export const USE_LAUNCH_SUBJECT = "Activate your FUTXPERFORM portal account";

/** The code email (Black Card). The code is in the headline and the text part; the link opens /launch, where the player types it. */
export function launchCodeMail(input: { code: string; baseUrl: string }): Mail {
  const launch = new URL(LAUNCH_PATH, input.baseUrl).href;
  return { subject: CODE_SUBJECT, ...renderEmail({
    preheader: `Your code is ${input.code}. It works for ${CODE_TTL_MINUTES} minutes.`, logoUrl: emailLogoUrl(launch), label: "Activation code", headline: input.code,
    blocks: [
      emailParagraph("Enter this 6-digit code on the activation page to set your password and open your portal."),
      emailButton(launch, "Open the activation page"),
      emailNote(`The code works for ${CODE_TTL_MINUTES} minutes and for ${MAX_ATTEMPTS} tries. A new code replaces this one. If you did not ask for it, ignore this email: nothing changes.`),
    ],
  }) };
}

/** For a player whose password is already set: no code, the way in instead. */
export function launchActiveMail(input: { baseUrl: string }): Mail {
  const login = new URL("/login", input.baseUrl).href, reset = new URL("/reset-password", input.baseUrl).href;
  return { subject: ACTIVE_SUBJECT, ...renderEmail({
    preheader: "Sign in with the password you already set.", logoUrl: emailLogoUrl(login), label: "Portal account", headline: "You already have an account.",
    blocks: [
      emailParagraph("Someone asked for an activation code for this email. Your portal account is already set up, so no code was sent."),
      emailButton(login, "Sign in"),
      emailLink(reset, "Forgot your password? Reset it"),
      emailNote("If you did not ask for this, ignore this email: nothing changes."),
    ],
  }) };
}

/** Forgot password for an imported player who has not activated yet, while /launch is on: the way to activate. */
export function useLaunchMail(input: { baseUrl: string }): Mail {
  const launch = new URL(LAUNCH_PATH, input.baseUrl).href;
  return { subject: USE_LAUNCH_SUBJECT, ...renderEmail({
    preheader: "Get a 6-digit code to set your password.", logoUrl: emailLogoUrl(launch), label: "Portal account", headline: "Activate your account.",
    blocks: [
      emailParagraph("Your portal account is ready but has no password yet. Open the activation page, enter this email and we will send you a 6-digit code to set your password."),
      emailButton(launch, "Activate your account"),
      emailNote("If you did not ask for this, ignore this email: nothing changes."),
    ],
  }) };
}
