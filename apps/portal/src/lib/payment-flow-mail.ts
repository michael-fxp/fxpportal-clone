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

/** Alerts to the funds reviewers (item 16): a proof to check, a split to approve, a card request to review (plan 2). No amount, reference or file name in the subject. */
export function reviewerAlertMail(input: { to: string; kind: "proof" | "split" | "card"; playerName: string; reviewUrl: string; amountMinor?: number; reason?: string }): Mail {
  const name = bodyLine(input.playerName) || "A player";
  const subject = input.kind === "proof" ? `Proof of payment to check: ${name}` : input.kind === "split" ? `Split to approve: ${name}` : `Card request to review: ${name}`;
  const lead = input.kind === "proof"
    ? `${name} uploaded a proof of payment${input.amountMinor ? ` (amount due ${euro(input.amountMinor)})` : ""}. Check the bank for the payment reference, then record the payment.`
    : input.kind === "split" ? `${name}'s setup has a split with amounts or a due date that are not the default. Nothing is sent to the player until you approve it.`
    : `${name} asked to pay by card${input.reason ? ` (reason: ${bodyLine(input.reason)})` : ""}. Approve with a Shopify invoice link at the standard price, decline with a reason, or contact the player first.`;
  const label = input.kind === "proof" ? "Check the proof" : input.kind === "split" ? "Review the split" : "Review the card request";
  const note = input.kind === "card" ? "Target: act within 12 hours." : "Target: a check within 24 hours.";
  const html = emailLayout({ preheader: lead, logoUrl: emailLogoUrl(input.reviewUrl), blocks: [emailParagraph(lead), emailButton(input.reviewUrl, label), emailNote(note)] });
  return { to: input.to, subject, html, text: [lead, `${label}: ${input.reviewUrl}`, note].join("\n\n") };
}

/*
 * Card request mails to the player (plan 2). These are card screens under the wording rule: they may name card, never "extra" or "5% more". The standard price is the card price.
 */
export const CARD_LINK_SUBJECT = "Your card payment link";
export const CARD_DECLINED_SUBJECT = "About your card payment request";
export const CARD_RETURNED_SUBJECT = "Pay by bank transfer";
export function cardLinkMail(input: { to: string; playerName: string; standardPrice: string; invoiceUrl: string; baseUrl: string }): Mail {
  const name = bodyLine(input.playerName) || "there";
  const lead = `Hi ${name}, your card payment link is ready. Pay ${input.standardPrice}, the standard price, in full through the secure Shopify invoice.`;
  const next = "We confirm your payment once Shopify shows it, then you're in. The link is also on your payment screen.";
  const screen = new URL("/player/payment", input.baseUrl).href;
  const html = emailLayout({ preheader: "Your card payment link is ready.", logoUrl: emailLogoUrl(screen), blocks: [emailParagraph(lead), emailButton(input.invoiceUrl, "Pay by card"), emailParagraph(next), emailLink(screen, "Open your payment screen")] });
  return { to: input.to, subject: CARD_LINK_SUBJECT, html, text: [lead, `Pay by card: ${input.invoiceUrl}`, next, `Open your payment screen: ${screen}`].join("\n\n") };
}
export function cardDeclinedMail(input: { to: string; playerName: string; reason: string; baseUrl: string }): Mail {
  const name = bodyLine(input.playerName) || "there";
  const lead = `Hi ${name}, we cannot offer card payment for your program this time.`;
  const reason = `Reason: ${bodyLine(input.reason)}`;
  const next = "Your bank transfer payment screen is open again with your original payment option. Contact FXP first about any payment issue.";
  const screen = new URL("/player/payment", input.baseUrl).href;
  const html = emailLayout({ preheader: "About your card payment request.", logoUrl: emailLogoUrl(screen), blocks: [emailParagraph(lead), emailParagraph(reason), emailParagraph(next), emailButton(screen, "Open your payment screen")] });
  return { to: input.to, subject: CARD_DECLINED_SUBJECT, html, text: [lead, reason, next, `Open your payment screen: ${screen}`].join("\n\n") };
}
export function cardReturnedMail(input: { to: string; playerName: string; baseUrl: string }): Mail {
  const name = bodyLine(input.playerName) || "there";
  const lead = `Hi ${name}, as agreed, you now pay by bank transfer. Your payment screen shows the bank details, your original payment option and your reference.`;
  const screen = new URL("/player/payment", input.baseUrl).href;
  const html = emailLayout({ preheader: "Pay by bank transfer.", logoUrl: emailLogoUrl(screen), blocks: [emailParagraph(lead), emailButton(screen, "Open your payment screen")] });
  return { to: input.to, subject: CARD_RETURNED_SUBJECT, html, text: [lead, `Open your payment screen: ${screen}`].join("\n\n") };
}
