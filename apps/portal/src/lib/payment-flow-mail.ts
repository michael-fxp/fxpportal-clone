import type { Mail } from "./approval-notice";
import { bodyLine, emailButton, emailLayout, emailLink, emailLogoUrl, emailNote, emailParagraph, emailRows } from "./email-layout";
import { euro, longDate, packageLabel, priceLine } from "./payment-plan";
import { NEW_FLOW_EXPIRY_NOTE, SET_PASSWORD_BUTTON } from "./player-invite-mail";
import type { LetterPlan } from "./payment-plan";

/**
 * The emails of the new payment flow (issue #145, plan 0108). Pure. Every text follows the wording rule: no "extra", no "5% more", and no card mention (none of these mails is a
 * card screen). The payment reference, bank details and file names are never in an email subject; bank details are never in an email at all (the player reads them on the payment screen).
 */

/** Who an email is for, as the evidence log records it. */
export type Recipient = "player" | "payer" | "parent" | "admin" | "closer";

/** The Acceptance Letter: one paragraph of plain sentences, also used for the PDF (acceptance-letter.ts). */
export type LetterInput = LetterPlan & {
  playerName: string; package: string; windows: string; offerExpiresOn: string; reference: string;
  /** Issue #152 (Fallbacks): the issue date (YYYY-MM-DD) and the deadline as worded for this recipient, from the letter snapshot. Without them: the date-only wording. */
  issuedOn?: string; heldUntil?: string;
};
export function letterLines(input: LetterInput): string[] {
  return [
    "Acceptance Letter",
    ...(input.issuedOn ? [longDate(input.issuedOn)] : []),
    `Dear ${bodyLine(input.playerName) || "Player"},`,
    `Congratulations. FUTXPERFORM has accepted you onto the ${packageLabel(input.package)} Program for: ${bodyLine(input.windows)}.`,
    priceLine(input),
    input.heldUntil ? `This offer is open until ${input.heldUntil}.` : `This offer is open until ${longDate(input.offerExpiresOn)}.`,
    `Your payment reference is ${input.reference}. Quote it on every transfer.`,
    "Next steps: set your password with the Set your password button in the email that carried this letter, accept the Terms of Service, then open your payment screen in the portal. It shows the bank details and the amount to transfer.",
    "We look forward to working with you.",
    "The FUTXPERFORM team",
  ];
}

export const LETTER_SUBJECT = "Your FUTXPERFORM Acceptance Letter";
export const PARENT_LETTER_SUBJECT = "Your FUTXPERFORM parent login and Acceptance Letter";
/** Plan 0109: the line under the "Set your password" button (issue #172: 30 days, then opens sign-in; J5: a new link from the sign-in page). */
export const LINK_EXPIRY_NOTE = NEW_FLOW_EXPIRY_NOTE;
/**
 * The email that carries the letter PDF. `copy` is the separate payer's copy (never a login button). Plan 0109, Gap 1 (J2): with `setPasswordUrl` it is the ONE setup email, the letter
 * and the login together: a primary "Set your password" button. Gap 5 (J7): `parent` is the parent's own letter email, with the parent's own link.
 */
export function letterMail(input: LetterInput & { to: string; copy: boolean; baseUrl: string; setPasswordUrl?: string; parent?: boolean }): Mail {
  const player = bodyLine(input.playerName) || "the player";
  const login = input.copy ? undefined : input.setPasswordUrl;
  const lead = input.parent
    ? `${player}'s Acceptance Letter is attached. You have your own FUTXPERFORM parent login, separate from ${player}'s, to follow their first step.`
    : input.copy ? `A copy of ${player}'s Acceptance Letter is attached. You are listed as the payer.` : "Your Acceptance Letter is attached.";
  const loginLine = login ? (input.parent ? "Set your password to open your parent page." : "Your login comes with this letter: set your password to open your Player Portal, accept the Terms of Service and complete your payment.") : undefined;
  const rows: [string, string][] = [["Program", packageLabel(input.package)], ["Window", bodyLine(input.windows)], ["Offer open until", input.heldUntil ?? longDate(input.offerExpiresOn)]];
  const price = priceLine(input);
  const signIn = new URL("/login", input.baseUrl).href;
  const html = emailLayout({
    preheader: login ? "Your Acceptance Letter and your FUTXPERFORM login." : "Your Acceptance Letter from FUTXPERFORM.", logoUrl: emailLogoUrl(signIn),
    blocks: [emailParagraph(lead), ...(login && loginLine ? [emailParagraph(loginLine), emailButton(login, SET_PASSWORD_BUTTON), emailNote(LINK_EXPIRY_NOTE)] : []),
      emailParagraph(price), emailRows(rows), ...(login ? [] : [emailLink(signIn, "Open the FUTXPERFORM portal")])],
  });
  const text = [lead, ...(login && loginLine ? [loginLine, `${SET_PASSWORD_BUTTON}: ${login}`, LINK_EXPIRY_NOTE] : []), price, ...rows.map(([label, value]) => `${label}: ${value}`),
    ...(login ? [] : [`Open the FUTXPERFORM portal: ${signIn}`])].join("\n\n");
  return { to: input.to, subject: input.parent ? PARENT_LETTER_SUBJECT : input.copy ? `${LETTER_SUBJECT} (copy)` : LETTER_SUBJECT, html, text };
}

/** The invitation lead for a new-flow player: the account exists before any payment, so it must not say "approved". */
export const SETUP_INVITE_INTRO = "Welcome to FUTXPERFORM. Set your password to open your Player Portal, accept the Terms of Service and complete your payment.";
/** Plan 0109, Gap 5: the lead of a parent's set-password email (their own login, never the player's). */
export const PARENT_INVITE_INTRO = "Welcome to FUTXPERFORM. Set your password to open your own parent login and follow your child's first step.";

export const YOURE_IN_SUBJECT = "You're in: welcome to FUTXPERFORM";
/** Plan 0109, Gap 6 (J9): the player's "You're in" line and its button to step 1 of the portal. */
export const YOURE_IN_STEP_ONE = "You're in. Go do Step 1";
export const STEP_ONE_PATH = "/player/home?step=onboarding";
export const PARENT_PACK_LINE = "Your child's Welcome Pack is attached";
/**
 * "You're in" at Funds received. `copy` is the separate payer's copy (Welcome Pack link). The player's own email says "You're in. Go do Step 1" with a button to step 1 (plan 0109, Gap 6).
 * `parent` is the parent's version (Gap 7): the player's Welcome Pack is ATTACHED by the caller, so it has no pack link.
 */
export function youreInMail(input: { to: string; playerName: string; copy: boolean; baseUrl: string; welcomePackUrl?: string; parent?: boolean }): Mail {
  const name = bodyLine(input.playerName) || "there";
  if (input.parent) {
    const lead = `We received the payment for ${name}. ${name} is in, and the team starts work now.`;
    const pack = `${PARENT_PACK_LINE}. Its steps are ${name}'s steps, so you can follow along.`;
    const page = new URL("/parent", input.baseUrl).href;
    const html = emailLayout({ preheader: "You're in. The team starts work now.", logoUrl: emailLogoUrl(page), blocks: [emailParagraph(lead), emailParagraph(pack), emailButton(page, "Open your parent page")] });
    return { to: input.to, subject: `${YOURE_IN_SUBJECT} (parent)`, html, text: [lead, pack, `Open your parent page: ${page}`].join("\n\n") };
  }
  const lead = input.copy ? `We received the payment for ${name}. ${name} is in, and the team starts work now.` : `Hi ${name}, we received your payment. ${YOURE_IN_STEP_ONE}.`;
  const next = input.copy ? "The player can sign in to the portal to follow each step." : "Step 1 in your portal shows You're in. Its Continue leads into your work steps: your CV and your highlight video.";
  const portal = new URL(input.copy ? "/login" : STEP_ONE_PATH, input.baseUrl).href;
  const label = input.copy ? "Open the portal" : "Go to Step 1";
  const html = emailLayout({
    preheader: input.copy ? "You're in. The team starts work now." : `${YOURE_IN_STEP_ONE}.`, logoUrl: emailLogoUrl(portal),
    blocks: [emailParagraph(lead), emailParagraph(next), emailButton(portal, label), ...(input.welcomePackUrl ? [emailLink(input.welcomePackUrl, "Welcome Pack (PDF)")] : [])],
  });
  const text = [lead, next, `${label}: ${portal}`, ...(input.welcomePackUrl ? [`Welcome Pack (PDF): ${input.welcomePackUrl}`] : [])].join("\n\n");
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
export function reviewerAlertMail(input: { to: string; kind: "proof" | "split" | "card"; playerName: string; reviewUrl: string; amountMinor?: number; reason?: string; seq?: 1 | 2 }): Mail {
  const name = bodyLine(input.playerName) || "A player";
  const subject = input.kind === "proof" ? `${input.seq === 2 ? "Second payment proof" : "Proof of payment"} to check: ${name}` : input.kind === "split" ? `Split to approve: ${name}` : `Card request to review: ${name}`;
  const lead = input.kind === "proof"
    ? `${name} uploaded a proof of ${input.seq === 2 ? "the second payment" : "payment"}${input.amountMinor ? ` (amount due ${euro(input.amountMinor)})` : ""}. Check the bank for the payment reference, then record the payment.`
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

/*
 * Phase 3: reminders to the payer (To confirm items 5 and 9) and flags to staff (items 5, 15, 16, 10). Reminders follow the wording rule with no card mention: they also go out in
 * Card requested and Card link sent, so they point to the payment screen without naming the method. Staff flags may name card (they are not player copy).
 */
export type ReminderKind = "1d" | "3d" | "expiry" | "second_7d" | "second_2d" | "second_due";
export const REMINDER_SUBJECT: Record<ReminderKind, string> = {
  "1d": "Complete your FUTXPERFORM payment", "3d": "Your FUTXPERFORM place is waiting", expiry: "Your FUTXPERFORM offer ends soon",
  second_7d: "Your second payment is due in 7 days", second_2d: "Your second payment is due in 2 days", second_due: "Your second payment is due today",
};
/**
 * Review round 6, item 2: the expiry reminder goes out in the last 24 hours, so on the expiry date itself or the day before. It names the date, or says "today" when `today` (the
 * business-time-zone date it is sent) is the expiry date; it never says "tomorrow".
 */
export const expiryWhen = (date: string, today?: string) => today === date ? `today, ${longDate(date)}` : longDate(date);
export function reminderSubject(kind: ReminderKind, date: string, today?: string): string {
  if (kind !== "expiry") return REMINDER_SUBJECT[kind];
  return today === date ? "Your FUTXPERFORM offer ends today" : `Your FUTXPERFORM offer ends on ${longDate(date)}`;
}
/** `deadline` (issue #152): a timed offer's exact time and zone ("Tuesday 17 November 2026, 18:00 Europe/London"); it replaces the end-of-day wording. Date-only plans leave it out. */
export function payerReminderMail(input: { to: string; kind: ReminderKind; playerName: string; payer: boolean; amount: string; date: string; baseUrl: string; today?: string; deadline?: string }): Mail {
  const name = bodyLine(input.playerName) || "the player";
  const who = input.payer ? `${name}'s` : "your";
  const second = input.kind.startsWith("second_");
  const lead = second
    ? `This is a reminder that ${who} second payment of ${input.amount} is due on ${longDate(input.date)}. Use the same reference as the first payment.`
    : input.kind === "expiry"
      ? `${input.payer ? `${name}'s` : "Your"} FUTXPERFORM offer ends ${input.deadline ? `on ${input.deadline}` : `at the end of ${expiryWhen(input.date, input.today)}`}. Complete the payment of ${input.amount} before then to keep the place.`
      : `${input.payer ? `${name}'s` : "Your"} FUTXPERFORM place is waiting. Complete the payment of ${input.amount} before the offer ends ${input.deadline ? `on ${input.deadline}` : `on ${longDate(input.date)}`}.`;
  const next = second ? "The payment screen shows the bank details and the reference. Upload the proof of payment there after the transfer." : "Sign in to the portal: the payment screen shows how to pay and the reference. Contact FXP first about any payment issue.";
  const link = new URL("/player/payment", input.baseUrl).href;
  const subject = reminderSubject(input.kind, input.date, input.today);
  const html = emailLayout({ preheader: subject, logoUrl: emailLogoUrl(link), blocks: [emailParagraph(lead), emailParagraph(next), emailButton(link, "Open the payment screen")] });
  return { to: input.to, subject, html, text: [lead, next, `Open the payment screen: ${link}`].join("\n\n") };
}

export type FlagKind = "check" | "funds" | "card" | "closer" | "overdue" | "expired_invoice";
export const FLAG_TITLE: Record<FlagKind, (name: string, seq?: number) => string> = {
  check: (name, seq) => `${seq === 2 ? "Second payment proof" : "Proof"} not checked in 24 hours: ${name}`,
  funds: (name, seq) => `${seq === 2 ? "Second payment" : "Funds"} not received 3 days after the proof: ${name}`,
  card: name => `Card request not acted on in 12 hours: ${name}`,
  closer: name => `Offer ends in 24 hours with no payment: ${name}`,
  overdue: name => `Second payment 4 days overdue: ${name}`,
  expired_invoice: name => `Offer expired with an open card link: ${name}`,
};
export const FLAG_BODY: Record<FlagKind, string> = {
  check: "Open the proof and select Proof checked, or reject it with a reason.",
  funds: "Check the bank for the payment reference. Record the payment when it arrives, or contact the player.",
  card: "Approve with a Shopify invoice link, decline with a reason, or contact the player first.",
  closer: "The offer ends within 24 hours. Contact the player, or set a new expiry date on the registration.",
  overdue: "The player is flagged as payment overdue. The flag clears when the second payment is recorded.",
  expired_invoice: "Cancel the unpaid Shopify invoice, then record Invoice cancelled. The portal removes the link.",
};
/** The flag body; the closer flag names the expiry date, or "today" (review round 6, item 2); a timed offer its exact time and zone (issue #152). */
export const flagBody = (kind: FlagKind, expiry?: { date: string; today: string; deadline?: string }) => kind === "closer" && expiry
  ? `The offer ends ${expiry.deadline ? `on ${expiry.deadline}` : `at the end of ${expiryWhen(expiry.date, expiry.today)}`}. Contact the player, or set a new expiry date on the registration.` : FLAG_BODY[kind];
export function staffFlagMail(input: { to: string; kind: FlagKind; playerName: string; reviewUrl: string; seq?: number; expiry?: { date: string; today: string; deadline?: string } }): Mail {
  const name = bodyLine(input.playerName) || "A player";
  const subject = FLAG_TITLE[input.kind](name, input.seq), body = flagBody(input.kind, input.expiry);
  const html = emailLayout({ preheader: subject, logoUrl: emailLogoUrl(input.reviewUrl), blocks: [emailParagraph(subject), emailParagraph(body), emailButton(input.reviewUrl, "Open the registration")] });
  return { to: input.to, subject, html, text: [subject, body, `Open the registration: ${input.reviewUrl}`].join("\n\n") };
}

/** Issue #176: the Confirmed Payment Invoice, with the PDF from Zoho Books attached. No reference or bank details; the amount is the one received, in its currency. */
export const INVOICE_SUBJECT = "Your FUTXPERFORM Confirmed Payment Invoice";
export function invoiceMail(input: { to: string; name: string; invoiceNumber: string | null; amount: string; baseUrl: string; attachment: { filename: string; content: string } }): Mail {
  const name = bodyLine(input.name) || "there";
  const lead = `Hi ${name}, thank you for your payment of ${input.amount}. Your Confirmed Payment Invoice${input.invoiceNumber ? ` ${bodyLine(input.invoiceNumber)}` : ""} is attached.`;
  const note = "Keep it for your records. Contact FXP first if any detail on it is wrong.";
  const portal = new URL("/player/home", input.baseUrl).href;
  const html = emailLayout({ preheader: "Your Confirmed Payment Invoice is attached.", logoUrl: emailLogoUrl(portal), blocks: [emailParagraph(lead), emailParagraph(note), emailButton(portal, "Open your portal")] });
  return { to: input.to, subject: INVOICE_SUBJECT, html, text: [lead, note, `Open your portal: ${portal}`].join("\n\n"), attachments: [input.attachment] };
}
