import { EMAIL_SUPPORT_ADDRESS } from "./email-layout";

/** Issue #364 (R2 §6.1): the contacts card after funds are confirmed, word for word. The address in it is a mailto: link. */
export const CONTACTS_AFTER_FUNDS = { before: "Questions or problems with the portal? Email ", email: EMAIL_SUPPORT_ADDRESS, after: "." } as const;
/** Issue #438: the same line with `support_messaging` on (proposed wording, owner sign-off pending): "Message the team" links to the player's team thread. */
export const CONTACTS_AFTER_FUNDS_MESSAGING = { before: "Questions or problems with the portal? ", link: "Message the team", after: "." } as const;
/** Issue #438: the contacts card's team row with `support_messaging` on (before funds are confirmed). */
export const CONTACTS_TEAM_ROW = { role: "Questions", name: "FUTXPERFORM Team", actionLabel: "Message" } as const;

const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

/**
 * Issue #364: the contacts card's email link, with the player's reference in the subject and the first line, so the closer or the onboarding team can find the record.
 * Null for anything that is not one email address (the row then shows no button).
 */
export function contactEmailHref(email: string | null | undefined, input: { playerName: string; reference: string | null; greeting: string }): string | null {
  const address = email?.trim() ?? "";
  if (!EMAIL.test(address)) return null;
  const who = input.playerName.trim() ? `, this is ${input.playerName.trim()}` : "";
  const subject = input.reference ? `FXP reference ${input.reference}` : "FUTXPERFORM";
  const body = `${input.greeting}${who}.${input.reference ? ` My FXP reference is ${input.reference}.` : ""}`;
  return `mailto:${address}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
