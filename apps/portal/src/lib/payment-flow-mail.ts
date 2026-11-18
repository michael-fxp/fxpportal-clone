import type { Mail } from "./approval-notice";
import { bodyLine, emailButton, emailLayout, emailLink, emailLogoUrl, emailNote, emailParagraph, emailRows } from "./email-layout";
import { euro, longDate, packageLabel, priceLine } from "./payment-plan";
import type { LetterPlan } from "./payment-plan";

/**
 * The emails of the new payment flow (issue #145, plan 0108). Pure. Every text follows the wording rule: no "extra", no "5% more", and no card mention (none of these mails is a
 * card screen). The payment reference, bank details and file names are never in an email subject; bank details are never in an email at all (the player reads them on the payment screen).
 */

/** Who an email is for, as the evidence log records it. */
export type Recipient = "player" | "payer" | "admin";

/** The Acceptance Letter: one paragraph of plain sentences, also used for the PDF (acceptance-letter.ts). */
export type LetterInput = LetterPlan & { playerName: string; package: string; windows: string; offerExpiresOn: string; reference: string };
export function letterLines(input: LetterInput): string[] {
  return [
    "Acceptance Letter",
    `Dear ${bodyLine(input.playerName) || "Player"},`,
    `Congratulations. FutXPerform has accepted you onto the ${packageLabel(input.package)} Program for: ${bodyLine(input.windows)}.`,
    priceLine(input),
    `This offer is open until ${longDate(input.offerExpiresOn)}.`,
    `Your payment reference is ${input.reference}. Quote it on every transfer.`,
    "Next steps: set your password with the link we sent you, accept the Program Terms, then open your payment screen in the portal. It shows the bank details and the amount to transfer.",
    "We look forward to working with you.",
    "The FutXPerform team",
  ];
}

export const LETTER_SUBJECT = "Your FutXPerform Acceptance Letter";
/** The email that carries the letter PDF. `copy` is the separate payer's copy. */
export function letterMail(input: LetterInput & { to: string; copy: boolean; baseUrl: string }): Mail {
  const lead = input.copy ? `A copy of ${bodyLine(input.playerName) || "the player"}'s Acceptance Letter is attached. You are listed as the payer.` : "Your Acceptance Letter is attached.";
  const rows: [string, string][] = [["Program", packageLabel(input.package)], ["Window", bodyLine(input.windows)], ["Offer open until", longDate(input.offerExpiresOn)]];
  const price = priceLine(input);
  const signIn = new URL("/login", input.baseUrl).href;
  const html = emailLayout({ preheader: "Your Acceptance Letter from FutXPerform.", logoUrl: emailLogoUrl(signIn), blocks: [emailParagraph(lead), emailParagraph(price), emailRows(rows), emailLink(signIn, "Open the FutXPerform portal")] });
  const text = [lead, price, ...rows.map(([label, value]) => `${label}: ${value}`), `Open the FutXPerform portal: ${signIn}`].join("\n\n");
  return { to: input.to, subject: input.copy ? `${LETTER_SUBJECT} (copy)` : LETTER_SUBJECT, html, text };
}

/** The invitation lead for a new-flow player: the account exists before any payment, so it must not say "approved". */
export const SETUP_INVITE_INTRO = "Welcome to FutXPerform. Set your password to open your Player Portal, accept the Program Terms and complete your payment.";

export const YOURE_IN_SUBJECT = "You're in: welcome to FutXPerform";
/** "You're in" at Funds received, with the Welcome Pack link. `copy` is the separate payer's copy. */
export function youreInMail(input: { to: string; playerName: string; copy: boolean; baseUrl: string; welcomePackUrl?: string }): Mail {
  const name = bodyLine(input.playerName) || "there";
  const lead = input.copy ? `We received the payment for ${name}. ${name} is in, and the team starts work now.` : `Hi ${name}, we received your payment. You're in, and the team starts work now.`;
  const next = input.copy ? "The player can sign in to the portal to follow each step." : "Sign in to the portal to follow each step: your CV and your highlight video.";
  const portal = new URL("/login", input.baseUrl).href;
  const html = emailLayout({
    preheader: "You're in. The team starts work now.", logoUrl: emailLogoUrl(portal),
    blocks: [emailParagraph(lead), emailParagraph(next), emailButton(portal, "Open the portal"), ...(input.welcomePackUrl ? [emailLink(input.welcomePackUrl, "Welcome Pack (PDF)")] : [])],
  });
  const text = [lead, next, `Open the portal: ${portal}`, ...(input.welcomePackUrl ? [`Welcome Pack (PDF): ${input.welcomePackUrl}`] : [])].join("\n\n");
  return { to: input.to, subject: input.copy ? `${YOURE_IN_SUBJECT} (copy)` : YOURE_IN_SUBJECT, html, text };
}

export const PROOF_REJECTED_SUBJECT = "We could not confirm your payment";
export function proofRejectedMail(input: { to: string; playerName: string; reason: string; baseUrl: string }): Mail {
  const name = bodyLine(input.playerName) || "there";
  const lead = `Hi ${name}, we checked the proof of payment you sent and could not confirm it.`;
  const reason = `Reason: ${bodyLine(input.reason)}`;
  const next = "Open your payment screen to send a new proof of payment. Contact FXP first about any payment issue.";
  const link = new URL("/player/payment", input.baseUrl).href;
  const html = emailLayout({ preheader: "We could not confirm your payment.", logoUrl: emailLogoUrl(link), blocks: [emailParagraph(lead), emailParagraph(reason), emailParagraph(next), emailButton(link, "Open your payment screen")] });
  return { to: input.to, subject: PROOF_REJECTED_SUBJECT, html, text: [lead, reason, next, `Open your payment screen: ${link}`].join("\n\n") };
}

/** Alerts to the funds reviewers (item 16): a proof to check, a split to approve. No amount, reference or file name in the subject. */
export function reviewerAlertMail(input: { to: string; kind: "proof" | "split"; playerName: string; reviewUrl: string; amountMinor?: number }): Mail {
  const name = bodyLine(input.playerName) || "A player";
  const subject = input.kind === "proof" ? `Proof of payment to check: ${name}` : `Split to approve: ${name}`;
  const lead = input.kind === "proof"
    ? `${name} uploaded a proof of payment${input.amountMinor ? ` (amount due ${euro(input.amountMinor)})` : ""}. Check the bank for the payment reference, then record the payment.`
    : `${name}'s setup has a split with amounts or a due date that are not the default. Nothing is sent to the player until you approve it.`;
  const label = input.kind === "proof" ? "Check the proof" : "Review the split";
  const html = emailLayout({ preheader: lead, logoUrl: emailLogoUrl(input.reviewUrl), blocks: [emailParagraph(lead), emailButton(input.reviewUrl, label), emailNote("Target: a check within 24 hours.")] });
  return { to: input.to, subject, html, text: [lead, `${label}: ${input.reviewUrl}`, "Target: a check within 24 hours."].join("\n\n") };
}
