import type { Mail } from "./approval-notice";
import { bodyLine, brandButton, brandEmailLayout, brandLink, brandNote, brandParagraph, emailButton, emailLayout, emailLogoUrl, emailNote, emailParagraph, emailStepList, emailSummaryCard } from "./email-layout";
import { playerDate } from "./dates";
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
  /** Issue #177: the offer deadline's day (YYYY-MM-DD) in the deadline's zone, from the snapshot (`offerDeadlineDay`), for the email's summary. Without it: `offerExpiresOn`. */
  deadlineOn?: string;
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
    "Next steps: open your portal with the button in the email that carried this letter and set your password, accept the Terms of Service, then open your payment screen in the portal. It shows the bank details and the amount to transfer.",
    "We look forward to working with you.",
    "The FUTXPERFORM team",
  ];
}

export const LETTER_SUBJECT = "Your FUTXPERFORM Acceptance Letter";
export const PARENT_LETTER_SUBJECT = "Your FUTXPERFORM parent login and Acceptance Letter";
/** Issue #177: the player's own letter subject starts with their first name ("Ana, your FUTXPERFORM Acceptance Letter"); without a name, the plain subject. One line (bodyLine). */
export const playerLetterSubject = (firstName: string) => { const name = bodyLine(firstName); return name ? `${name}, your FUTXPERFORM Acceptance Letter` : LETTER_SUBJECT; };
/** Issue #177: the player letter's one button, to the 30-day set-password link (account not active yet) or to sign-in. */
export const OPEN_PORTAL_BUTTON = "Open your portal";
/** Plan 0109: the line under the set-password button (issue #172: 30 days, then opens sign-in; J5: a new link from the sign-in page). */
export const LINK_EXPIRY_NOTE = NEW_FLOW_EXPIRY_NOTE;
/** The first word of a name, for a headline ("Ana Player" to "Ana"). */
export const firstWord = (name: string) => bodyLine(name).split(" ")[0] ?? "";
/** Issue #177: a first-name headline ("Ana, we could not confirm your payment."), or the words alone, capitalised, without a name. */
export function headlineFor(playerName: string, words: string): string {
  const first = firstWord(playerName);
  return first ? `${first}, ${words}.` : `${words.charAt(0).toUpperCase()}${words.slice(1)}.`;
}
/** Issue #177: the amount of the letter summary, in the offer currency (EUR): the full price, or the first and second payments of a split. */
export function letterAmount(plan: LetterPlan): string {
  if (plan.paymentOption === "split" && plan.splitFirstMinor && plan.splitSecondMinor) return `${euro(plan.splitFirstMinor)} now, then ${euro(plan.splitSecondMinor)}`;
  return euro(plan.btPriceMinor);
}
/** Issue #177: the letter email's summary card. The deadline is the day only, DD/MM/YYYY (the time and zone are in the attached letter). */
export const letterSummary = (input: LetterInput): [string, string][] => [
  ["Program", packageLabel(input.package)], ["Window", bodyLine(input.windows)], ["Amount", letterAmount(input)], ["Offer deadline", playerDate(input.deadlineOn ?? input.offerExpiresOn)],
];
/**
 * The email that carries the letter PDF. `copy` is the separate payer's copy (never a login button). Plan 0109, Gap 1 (J2): with `setPasswordUrl` it is the ONE setup email, the letter
 * and the login together. Gap 5 (J7): `parent` is the parent's own letter email, with the parent's own link (a "Set your password" button).
 * Issue #177: the brand template. The player's subject starts with their first name; their one button is "Open your portal", to the set-password link, or to sign-in when the account
 * is already active. A summary card: program, window, amount, offer deadline (date only).
 */
export function letterMail(input: LetterInput & { to: string; copy: boolean; baseUrl: string; setPasswordUrl?: string; parent?: boolean; firstName?: string; whatsappUrl?: string }): Mail {
  const player = bodyLine(input.playerName) || "the player";
  const login = input.copy ? undefined : input.setPasswordUrl;
  const own = !input.copy && !input.parent;
  const first = bodyLine(input.firstName ?? "") || firstWord(input.playerName);
  const lead = input.parent
    ? `${player}'s Acceptance Letter is attached. You have your own FUTXPERFORM parent login, separate from ${player}'s, to follow their first step.`
    : input.copy ? `A copy of ${player}'s Acceptance Letter is attached. You are listed as the payer.` : "Your Acceptance Letter is attached.";
  const loginLine = login ? (input.parent ? "Set your password to open your parent page." : "Your login comes with this letter: set your password to open your Player Portal, accept the Terms of Service and complete your payment.") : undefined;
  const rows = letterSummary(input);
  const price = priceLine(input);
  const signIn = new URL("/login", input.baseUrl).href;
  const headline = own ? (first ? `Congratulations, ${first}.` : "Congratulations.") : `${player}'s Acceptance Letter`;
  const line = own ? `You are accepted onto the FUTXPERFORM ${packageLabel(input.package)} Program. ${lead}` : lead;
  // The player's one button opens the portal (set-password link, else sign-in); the parent's sets their password; the payer's copy has a plain link.
  const button = own ? { href: login ?? signIn, label: OPEN_PORTAL_BUTTON } : input.parent && login ? { href: login, label: SET_PASSWORD_BUTTON } : undefined;
  const html = brandEmailLayout({
    preheader: login ? "Your Acceptance Letter and your FUTXPERFORM login." : "Your Acceptance Letter from FUTXPERFORM.", logoUrl: emailLogoUrl(signIn), headline, line, whatsappUrl: input.whatsappUrl,
    blocks: [...(loginLine ? [brandParagraph(loginLine)] : []), ...(button ? [brandButton(button.href, button.label)] : []), ...(login ? [brandNote(LINK_EXPIRY_NOTE)] : []),
      emailSummaryCard(rows, "Your offer"), brandNote(price), ...(button ? [] : [brandLink(signIn, "Open the FUTXPERFORM portal")])],
  });
  const text = [...(own ? [headline, line] : [lead]), ...(loginLine ? [loginLine] : []), ...(button ? [`${button.label}: ${button.href}`] : []), ...(login ? [LINK_EXPIRY_NOTE] : []),
    ...rows.map(([label, value]) => `${label}: ${value}`), price, ...(button ? [] : [`Open the FUTXPERFORM portal: ${signIn}`])].join("\n\n");
  return { to: input.to, subject: input.parent ? PARENT_LETTER_SUBJECT : input.copy ? `${LETTER_SUBJECT} (copy)` : playerLetterSubject(first), html, text };
}

/** The invitation lead for a new-flow player: the account exists before any payment, so it must not say "approved". */
export const SETUP_INVITE_INTRO = "Welcome to FUTXPERFORM. Set your password to open your Player Portal, accept the Terms of Service and complete your payment.";
/** Plan 0109, Gap 5: the lead of a parent's set-password email (their own login, never the player's). */
export const PARENT_INVITE_INTRO = "Welcome to FUTXPERFORM. Set your password to open your own parent login and follow your child's first step.";

export const YOURE_IN_SUBJECT = "You're in: welcome to FUTXPERFORM";
/** Issue #177: the player's welcome line and their one button, to the portal home where the profile starts (no named manager). */
export const YOURE_IN_WELCOME = "We received your payment. Welcome to FUTXPERFORM.";
export const START_PROFILE_BUTTON = "Start your profile";
export const START_PROFILE_PATH = "/player/home";
/** Issue #177: what happens in the next 2 business days (draft wording, to be confirmed). */
export const NEXT_TWO_DAYS_TITLE = "Your next 2 business days";
export const NEXT_TWO_DAYS: readonly string[] = [
  "Our team opens your player file and starts work on your program.",
  "Start your profile in the portal: your CV details first, then your highlight video.",
  "If we need anything from you, we message you on WhatsApp.",
];
export const PARENT_PACK_LINE = "Your child's Welcome Pack is attached";
export const PLAYER_PACK_LINE = "Your Welcome Pack is attached: read it before your first week.";
/**
 * "You're in" at Funds received. `copy` is the separate payer's copy: no Welcome Pack and no link (issue #307). `parent` is the parent's version (Gap 7). Issue #307: the pack is
 * ATTACHED by the caller to the player's and the parent's emails (`packAttached`: the body says so); no email carries a pack link. Issue #177: the player's own email is the
 * welcome line, the next 2 business days and a "Start your profile" button; WhatsApp support is in the footer.
 */
export function youreInMail(input: { to: string; playerName: string; copy: boolean; baseUrl: string; packAttached?: boolean; parent?: boolean; whatsappUrl?: string }): Mail {
  const name = bodyLine(input.playerName) || "there";
  const whatsappUrl = input.whatsappUrl;
  if (input.parent) {
    const lead = `We received the payment for ${name}. ${name} is in, and the team starts work now.`;
    const pack = input.packAttached ? [`${PARENT_PACK_LINE}. Its steps are ${name}'s steps, so you can follow along.`] : [];
    const page = new URL("/parent", input.baseUrl).href;
    const html = brandEmailLayout({ preheader: "You're in. The team starts work now.", logoUrl: emailLogoUrl(page), headline: `${name} is in.`, line: lead, whatsappUrl, blocks: [...pack.map(line => brandParagraph(line)), brandButton(page, "Open your parent page")] });
    return { to: input.to, subject: `${YOURE_IN_SUBJECT} (parent)`, html, text: [lead, ...pack, `Open your parent page: ${page}`].join("\n\n") };
  }
  if (input.copy) {
    const lead = `We received the payment for ${name}. ${name} is in, and the team starts work now.`;
    const next = "The player can sign in to the portal to follow each step.";
    const portal = new URL("/login", input.baseUrl).href;
    const html = brandEmailLayout({ preheader: "You're in. The team starts work now.", logoUrl: emailLogoUrl(portal), headline: `${name} is in.`, line: lead, whatsappUrl, blocks: [brandParagraph(next), brandButton(portal, "Open the portal")] });
    return { to: input.to, subject: `${YOURE_IN_SUBJECT} (copy)`, html, text: [lead, next, `Open the portal: ${portal}`].join("\n\n") };
  }
  const first = firstWord(input.playerName);
  const headline = first ? `${first}, you're in.` : "You're in.";
  const start = new URL(START_PROFILE_PATH, input.baseUrl).href;
  const pack = input.packAttached ? [PLAYER_PACK_LINE] : [];
  const html = brandEmailLayout({
    preheader: YOURE_IN_WELCOME, logoUrl: emailLogoUrl(start), headline, line: YOURE_IN_WELCOME, whatsappUrl,
    blocks: [emailStepList(NEXT_TWO_DAYS_TITLE, NEXT_TWO_DAYS), brandButton(start, START_PROFILE_BUTTON), ...pack.map(line => brandParagraph(line))],
  });
  const text = [headline, YOURE_IN_WELCOME, `${NEXT_TWO_DAYS_TITLE}:`, ...NEXT_TWO_DAYS.map((item, index) => `${index + 1}. ${item}`), `${START_PROFILE_BUTTON}: ${start}`, ...pack,
    ...(whatsappUrl ? [`Questions? Message us on WhatsApp: ${whatsappUrl}`] : [])].join("\n\n");
  return { to: input.to, subject: YOURE_IN_SUBJECT, html, text };
}

export const WELCOME_PACK_SUBJECT = "Your FUTXPERFORM Welcome Pack";
/**
 * Issue #307: the short Welcome Pack email (the pack ATTACHED by the caller): an admin's Resend to the player or the parent, and a parent who already had a login when they were
 * linked after Funds received (decision D4). No link to the pack.
 */
export function welcomePackMail(input: { to: string; playerName: string; parent: boolean; baseUrl: string; whatsappUrl?: string }): Mail {
  const name = bodyLine(input.playerName) || "there", first = firstWord(input.playerName);
  const page = new URL(input.parent ? "/parent" : "/login", input.baseUrl).href;
  const lead = input.parent ? `${PARENT_PACK_LINE}. Its steps are ${name}'s steps, so you can follow along.` : PLAYER_PACK_LINE;
  const button = input.parent ? "Open your parent page" : "Open the portal";
  const headline = input.parent ? `${name}'s Welcome Pack` : first ? `${first}, your Welcome Pack` : "Your Welcome Pack";
  const html = brandEmailLayout({ preheader: "Your FUTXPERFORM Welcome Pack is attached.", logoUrl: emailLogoUrl(page), headline, line: lead, whatsappUrl: input.whatsappUrl, blocks: [brandButton(page, button)] });
  return { to: input.to, subject: WELCOME_PACK_SUBJECT, html, text: [headline, lead, `${button}: ${page}`, ...(input.whatsappUrl ? [`Questions? Message us on WhatsApp: ${input.whatsappUrl}`] : [])].join("\n\n") };
}

export const PROOF_REJECTED_SUBJECT = "We could not confirm your payment";
export function proofRejectedMail(input: { to: string; playerName: string; reason: string; baseUrl: string; whatsappUrl?: string }): Mail {
  const name = bodyLine(input.playerName) || "there";
  const lead = `Hi ${name}, we checked the proof of payment you sent and could not confirm it.`;
  const reason = `Reason: ${bodyLine(input.reason)}`;
  const next = "Open your payment screen to send a new proof of payment. Contact FXP first about any payment issue.";
  const link = new URL("/player/payment", input.baseUrl).href;
  const html = brandEmailLayout({
    preheader: "We could not confirm your payment.", logoUrl: emailLogoUrl(link), headline: headlineFor(input.playerName, "we could not confirm your payment"), line: "We checked the proof of payment you sent.",
    whatsappUrl: input.whatsappUrl, blocks: [brandParagraph(reason), brandParagraph(next), brandButton(link, "Open your payment screen")],
  });
  return { to: input.to, subject: PROOF_REJECTED_SUBJECT, html, text: [lead, reason, next, `Open your payment screen: ${link}`].join("\n\n") };
}
/** Alerts to the funds reviewers (item 16): a proof to check, a split to approve, a card request to review (plan 2). No amount, reference or file name in the subject. */
export function reviewerAlertMail(input: { to: string; kind: "proof" | "split" | "card" | "due_date"; playerName: string; reviewUrl: string; amountMinor?: number; reason?: string; seq?: number }): Mail {
  const name = bodyLine(input.playerName) || "A player";
  const subject = input.kind === "proof" ? `${(input.seq ?? 1) > 2 ? `Instalment ${input.seq} proof` : input.seq === 2 ? "Second payment proof" : "Proof of payment"} to check: ${name}` : input.kind === "split" ? `Split to approve: ${name}` : input.kind === "due_date" ? `Payment date change to review: ${name}` : `Card request to review: ${name}`;
  const lead = input.kind === "proof"
    ? `${name} uploaded a proof of ${(input.seq ?? 1) > 2 ? `instalment ${input.seq}` : input.seq === 2 ? "the second payment" : "payment"}${input.amountMinor ? ` (amount due ${euro(input.amountMinor)})` : ""}. Check the bank for the payment reference, then record the payment.`
    : input.kind === "split" ? `${name}'s setup has a custom price, custom amounts or a Custom plan. Nothing is sent to the player until you approve it.`
    : input.kind === "due_date" ? `${name} asked for a different second payment date${input.reason ? ` (reason: ${bodyLine(input.reason)})` : ""}. Approve it, or decline it with a reason the player can act on.`
    : `${name} has an open card request from before card payment stopped being available on request${input.reason ? ` (reason: ${bodyLine(input.reason)})` : ""}. Decline it with a reason, or approve it with a Shopify invoice link if the team agreed to it.`;
  const label = input.kind === "proof" ? "Check the proof" : input.kind === "split" ? "Review the split" : input.kind === "due_date" ? "Review the date change" : "Review the card request";
  const note = input.kind === "card" ? "Target: act within 12 hours." : "Target: a check within 24 hours.";
  const html = emailLayout({ preheader: lead, logoUrl: emailLogoUrl(input.reviewUrl), blocks: [emailParagraph(lead), emailButton(input.reviewUrl, label), emailNote(note)] });
  return { to: input.to, subject, html, text: [lead, `${label}: ${input.reviewUrl}`, note].join("\n\n") };
}

/*
 * Card mails to the player (plan 2; issue #180: no card on request, a funds reviewer may issue a card link). These are card screens under the wording rule: they may name card, never
 * "extra" or "5% more". The price is the card price of the link: a staff-issued link's own price, or the standard price of an older request. Never how it was worked out.
 */
export const CARD_LINK_SUBJECT = "Your card payment link";
export const CARD_DECLINED_SUBJECT = "About your card payment request";
export const CARD_RETURNED_SUBJECT = "Pay by bank transfer";
export function cardLinkMail(input: { to: string; playerName: string; price: string; invoiceUrl: string; baseUrl: string; whatsappUrl?: string }): Mail {
  const name = bodyLine(input.playerName) || "there";
  const lead = `Hi ${name}, your card payment link is ready. Pay ${input.price} in full through the secure Shopify invoice.`;
  const next = "We confirm your payment once Shopify shows it, then you're in. The link is also on your payment screen.";
  const screen = new URL("/player/payment", input.baseUrl).href;
  const html = brandEmailLayout({
    preheader: "Your card payment link is ready.", logoUrl: emailLogoUrl(screen), headline: headlineFor(input.playerName, "your card payment link is ready"), whatsappUrl: input.whatsappUrl,
    line: `Pay ${input.price} in full through the secure Shopify invoice.`, blocks: [brandButton(input.invoiceUrl, "Pay by card"), brandParagraph(next), brandLink(screen, "Open your payment screen")],
  });
  return { to: input.to, subject: CARD_LINK_SUBJECT, html, text: [lead, `Pay by card: ${input.invoiceUrl}`, next, `Open your payment screen: ${screen}`].join("\n\n") };
}
export function cardDeclinedMail(input: { to: string; playerName: string; reason: string; baseUrl: string; whatsappUrl?: string }): Mail {
  const name = bodyLine(input.playerName) || "there";
  const lead = `Hi ${name}, we cannot offer card payment for your program this time.`;
  const reason = `Reason: ${bodyLine(input.reason)}`;
  const next = "Your bank transfer payment screen is open again with your original payment option. Contact FXP first about any payment issue.";
  const screen = new URL("/player/payment", input.baseUrl).href;
  const html = brandEmailLayout({
    preheader: "About your card payment request.", logoUrl: emailLogoUrl(screen), headline: headlineFor(input.playerName, "about your card payment request"), whatsappUrl: input.whatsappUrl,
    line: "We cannot offer card payment for your program this time.", blocks: [brandParagraph(reason), brandParagraph(next), brandButton(screen, "Open your payment screen")],
  });
  return { to: input.to, subject: CARD_DECLINED_SUBJECT, html, text: [lead, reason, next, `Open your payment screen: ${screen}`].join("\n\n") };
}
export function cardReturnedMail(input: { to: string; playerName: string; baseUrl: string; whatsappUrl?: string }): Mail {
  const name = bodyLine(input.playerName) || "there";
  const lead = `Hi ${name}, as agreed, you now pay by bank transfer. Your payment screen shows the bank details, your original payment option and your reference.`;
  const screen = new URL("/player/payment", input.baseUrl).href;
  const html = brandEmailLayout({
    preheader: "Pay by bank transfer.", logoUrl: emailLogoUrl(screen), headline: headlineFor(input.playerName, "as agreed, you now pay by bank transfer"), whatsappUrl: input.whatsappUrl,
    line: "Your payment screen shows the bank details, your original payment option and your reference.", blocks: [brandButton(screen, "Open your payment screen")],
  });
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
export function payerReminderMail(input: { to: string; kind: ReminderKind; playerName: string; payer: boolean; amount: string; date: string; baseUrl: string; today?: string; deadline?: string; whatsappUrl?: string }): Mail {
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
  // Issue #177: the brand template. The payer may not be the player, so the headline is the subject, not a first name.
  const html = brandEmailLayout({ preheader: subject, logoUrl: emailLogoUrl(link), headline: subject, whatsappUrl: input.whatsappUrl, blocks: [brandParagraph(lead), brandParagraph(next), brandButton(link, "Open the payment screen")] });
  return { to: input.to, subject, html, text: [lead, next, `Open the payment screen: ${link}`].join("\n\n") };
}

export type FlagKind = "check" | "funds" | "card" | "closer" | "overdue" | "expired_invoice";
export const FLAG_TITLE: Record<FlagKind, (name: string, seq?: number) => string> = {
  check: (name, seq) => `${(seq ?? 1) > 2 ? `Instalment ${seq} proof` : seq === 2 ? "Second payment proof" : "Proof"} not checked in 24 hours: ${name}`,
  funds: (name, seq) => `${(seq ?? 1) > 2 ? `Instalment ${seq}` : seq === 2 ? "Second payment" : "Funds"} not received 3 days after the proof: ${name}`,
  card: name => `Card request not acted on in 12 hours: ${name}`,
  closer: name => `Offer ends in 24 hours with no payment: ${name}`,
  overdue: name => `Second payment 4 days overdue: ${name}`,
  expired_invoice: name => `Offer expired with an open card link: ${name}`,
};
export const FLAG_BODY: Record<FlagKind, string> = {
  check: "Open the proof and select Proof checked, or reject it with a reason.",
  funds: "Check the bank for the payment reference. Record the payment when it arrives, or contact the player.",
  card: "This card request is from before card payment stopped being available on request. Decline it with a reason, or approve it with a Shopify invoice link if the team agreed to it.",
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
/** Issue #177: the brand template, like the other player mails; the subject and text stay as they were. The headline has no first name: the invoice name may be a company. */
export function invoiceMail(input: { to: string; name: string; invoiceNumber: string | null; amount: string; baseUrl: string; attachment: { filename: string; content: string }; whatsappUrl?: string }): Mail {
  const name = bodyLine(input.name) || "there";
  const lead = `Hi ${name}, thank you for your payment of ${input.amount}. Your Confirmed Payment Invoice${input.invoiceNumber ? ` ${bodyLine(input.invoiceNumber)}` : ""} is attached.`;
  const note = "Keep it for your records. Contact FXP first if any detail on it is wrong.";
  const portal = new URL("/player/home", input.baseUrl).href;
  const html = brandEmailLayout({
    preheader: "Your Confirmed Payment Invoice is attached.", logoUrl: emailLogoUrl(portal), headline: "Thank you for your payment.", whatsappUrl: input.whatsappUrl,
    line: `Hi ${name}, your Confirmed Payment Invoice${input.invoiceNumber ? ` ${bodyLine(input.invoiceNumber)}` : ""} for ${input.amount} is attached.`, blocks: [brandParagraph(note), brandButton(portal, "Open your portal")],
  });
  return { to: input.to, subject: INVOICE_SUBJECT, html, text: [lead, note, `Open your portal: ${portal}`].join("\n\n"), attachments: [input.attachment] };
}

/** Issue #226: the confirmation after the player adds window 2 before paying. The sent letter stays as it was; this email and the payment screen carry the new amount. */
export const PACKAGE_UPGRADED_SUBJECT = "You upgraded to Two Window";
export function packageUpgradedMail(input: { to: string; playerName: string; program: string; price: string; payment: string; baseUrl: string; whatsappUrl?: string }): Mail {
  const name = bodyLine(input.playerName) || "there";
  const lead = `Hi ${name}, you added window 2 before paying. Your program is now ${input.program}.`;
  const price = `Your new price is ${input.price} (${input.payment}). Your Acceptance Letter stays as it was; your payment screen shows the new amount in your currency.`;
  const screen = new URL("/player/payment", input.baseUrl).href;
  const html = brandEmailLayout({
    preheader: "You added window 2 before paying.", logoUrl: emailLogoUrl(screen), headline: headlineFor(input.playerName, "you upgraded to Two Window"), whatsappUrl: input.whatsappUrl,
    line: `Your program is now ${input.program}.`, blocks: [brandParagraph(price), brandButton(screen, "Open your payment screen")],
  });
  return { to: input.to, subject: PACKAGE_UPGRADED_SUBJECT, html, text: [lead, price, `Open your payment screen: ${screen}`].join("\n\n") };
}
