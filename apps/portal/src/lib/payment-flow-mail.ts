import type { Mail } from "./approval-notice";
import { EMAIL_SUPPORT_ADDRESS, bodyLine, emailButton, emailLink, emailLogoUrl, emailNote, emailParagraph, emailRows, emailSteps, renderEmail } from "./email-layout";
import type { EmailRow } from "./email-layout";
import { playerDate } from "./dates";
import { PLAYER_TIME_WORDS, copyTimeWords } from "./letter-fields";
import { PAYMENT_METHOD_LINE, amountMinorOk, euro, packageLabel, planPaymentsMinor, planTotalMinor, priceLine, scheduleText, secondDueText } from "./payment-plan";
import { PAYER_RECOVERY_LINE, PLAYER_RECOVERY_LINE, SET_PASSWORD_BUTTON, setPasswordLinkLine } from "./player-invite-mail";
import type { LetterPlan } from "./payment-plan";
import { cardDeclineSentence } from "./card-decline";
import type { CardDeclineReason } from "./card-decline";
import { ADMIN_FLAG_BODY, ADMIN_FLAG_KINDS, ADMIN_FLAG_LABEL } from "./admin-flags";
import type { AdminFlagKind } from "./admin-flags";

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
  /** Issue #337, PR D (decision 10): the plan version of an updated letter (2 and up); the title carries the mark. Without it: the first letter. */
  version?: number;
  /**
   * Issue #359: the agreed currency's amount for a EUR amount, as the player's payment screen shows it (the offer currency at the locked rate or fixed price). Without it: euros.
   * Used for the email's summary rows only; the letter PDF keeps its own wording.
   */
  money?: (eurMinor: number) => string;
  /** The agreed currency's total of several EUR payments, each quoted on its own and then added (`quoteTotalMinor`), so it equals the rows. Without it: the euro total. */
  moneyTotal?: (eurMinors: readonly number[]) => string;
};
export function letterLines(input: LetterInput): string[] {
  return [
    input.version && input.version > 1 ? `Acceptance Letter (updated, version ${input.version})` : "Acceptance Letter",
    ...(input.issuedOn ? [playerDate(input.issuedOn)] : []),
    `Dear ${bodyLine(input.playerName) || "Player"},`,
    `Congratulations. FUTXPERFORM has accepted you onto the ${packageLabel(input.package)} Program for: ${bodyLine(input.windows)}.`,
    priceLine(input),
    ...(paidInParts(input) ? [`Total: ${euro(planTotalMinor(input))}.`] : []),
    PAYMENT_METHOD_LINE,
    input.heldUntil ? `This offer is open until ${input.heldUntil}.` : `This offer is open until ${playerDate(input.offerExpiresOn)}.`,
    `Your payment reference is ${input.reference}. Quote it on every transfer.`,
    "Next steps: open your portal with the button in the email that carried this letter and set your password, then open your payment screen in the portal. It shows the bank details and the amount to transfer.",
    "We look forward to working with you.",
    "The FUTXPERFORM team",
  ];
}

export const LETTER_SUBJECT = "Your FUTXPERFORM Acceptance Letter";
/** Issue #177: the player's own letter subject starts with their first name ("Ana, your FUTXPERFORM Acceptance Letter"); without a name, the plain subject. One line (bodyLine). */
export const playerLetterSubject = (firstName: string) => { const name = firstWord(firstName); return name ? `${name}, your FUTXPERFORM Acceptance Letter` : LETTER_SUBJECT; };
/** Issue #337 (designs 04 and 05): the parent's and the payer's letter subject names the player ("Ana's FUTXPERFORM Acceptance Letter"). */
export const namedLetterSubject = (playerName: string) => { const name = firstWord(playerName); return name ? `${name}'s FUTXPERFORM Acceptance Letter` : LETTER_SUBJECT; };
/** Issue #177: the player letter's one button, to the 30-day set-password link (account not active yet); issue #337 (design 03): "Sign in to your portal" when it is active. */
export const OPEN_PORTAL_BUTTON = "Open your portal";
export const SIGN_IN_BUTTON = "Sign in to your portal";
/** The first word of a name, on one line, for a headline or a subject ("Ana Player" to "Ana"). */
export const firstWord = (name: string) => bodyLine(name).split(" ")[0] ?? "";
/** A first-name headline ("Ana, we need a new proof of payment."), or the words alone, capitalised, without a name. */
export function headlineFor(playerName: string, words: string): string {
  const first = firstWord(playerName);
  return first ? `${first}, ${words}.` : `${words.charAt(0).toUpperCase()}${words.slice(1)}.`;
}
/** The same for a subject (no full stop). */
const subjectFor = (playerName: string, words: string) => { const first = firstWord(playerName); return first ? `${first}, ${words}` : `${words.charAt(0).toUpperCase()}${words.slice(1)}`; };
/** "Ana's" for a headline or a sentence about the player; "the player's" without a name. */
const possessive = (playerName: string) => { const first = firstWord(playerName); return first ? `${first}'s` : "the player's"; };
const capital = (value: string) => `${value.charAt(0).toUpperCase()}${value.slice(1)}`;

/** Issue #177: the amount of the letter summary, in the offer currency (EUR): the full price, or the first and second payments of a split. */
export function letterAmount(plan: LetterPlan & { money?: (eurMinor: number) => string }): string {
  const money = amountText(plan.money);
  if (plan.paymentOption === "split" && plan.splitFirstMinor && plan.splitSecondMinor) return `${money(plan.splitFirstMinor)} now, then ${money(plan.splitSecondMinor)}`;
  return money(plan.btPriceMinor);
}
/** Issue #359: an amount in the agreed currency (euros by default). A missing or broken amount never prints "€NaN": it reads "to be confirmed" (the send is held before this). */
const amountText = (money: ((eurMinor: number) => string) | undefined) => (minor: number | null | undefined) => amountMinorOk(minor) ? (money ?? euro)(minor) : "to be confirmed";
/** True when the plan is paid in more than one payment (a split or an approved Custom schedule). */
const paidInParts = (plan: LetterPlan) => !!plan.schedule?.length || (plan.paymentOption === "split" && !!plan.splitFirstMinor && !!plan.splitSecondMinor);
/**
 * Issue #337 (designs 01 to 05): the letter email's summary. Program, windows, then the money: "Investment" for one payment, "First payment" and "Second payment" for a split, the
 * schedule for a Custom plan; then the place-held date (the day only, DD/MM/YYYY; the time and zone are in the attached letter), in gold.
 */
export const letterSummary = (input: LetterInput): EmailRow[] => {
  const money = amountText(input.money);
  return [
    ["Program", packageLabel(input.package)], ["Windows", bodyLine(input.windows)],
    ...(input.schedule?.length ? [["Payment plan", scheduleText(input.schedule, playerDate)] as EmailRow]
      : input.paymentOption === "split" && input.splitFirstMinor && input.splitSecondMinor
        ? [["First payment", `${money(input.splitFirstMinor)} now`], ["Second payment", secondDueText({ splitSecondMinor: input.splitSecondMinor, splitDueDate: input.splitDueDate, firstFundsOn: input.firstFundsOn, pickRequired: input.pickRequired, followsVideo: input.followsVideo, videoApprovedOn: input.videoApprovedOn }, playerDate, input.money)]] as EmailRow[]
        : [["Investment", `${money(input.btPriceMinor)} by bank transfer`] as EmailRow]),
    ...(paidInParts(input) ? [["Total", amountMinorOk(planTotalMinor(input)) ? (input.moneyTotal ?? (minors => euro(minors.reduce((sum, minor) => sum + minor, 0))))(planPaymentsMinor(input)) : "to be confirmed"] as EmailRow] : []),
    ["Place held until", playerDate(input.deadlineOn ?? input.offerExpiresOn), true],
  ];
};
/**
 * The email that carries the letter PDF. `copy` is the separate payer's copy (never a login button). Plan 0109, Gap 1 (J2): with `setPasswordUrl` it is the ONE setup email, the letter
 * and the login together. Gap 5 (J7): `parent` is the parent's own letter email, with the parent's own link (a "Set your password" button).
 * Issue #337: designs 01 (full payment), 02 (split), 03 (account already active: "Sign in to your portal"), 04 (parent) and 05 (payer copy).
 */
export function letterMail(input: LetterInput & { to: string; copy: boolean; baseUrl: string; setPasswordUrl?: string; parent?: boolean; firstName?: string; city?: string }): Mail {
  const login = input.copy ? undefined : input.setPasswordUrl;
  const first = firstWord(input.firstName ?? "") || firstWord(input.playerName);
  const program = packageLabel(input.package);
  const signIn = new URL("/login", input.baseUrl).href;
  const rows = emailRows(letterSummary(input));
  // Issue #595 (R3 5.1): designs 01 to 04 say how long the link works: until the place held date (the same day as the "Place held until" row), 23:59 the player's time. Issue #603: an active account
  // (design 03, and 04 for a parent who already has a login) has the sign in button only, so it carries the one recovery line of 4.4 and no expiry date.
  const note = login ? [emailNote(setPasswordLinkLine({ heldUntil: playerDate(input.deadlineOn ?? input.offerExpiresOn), city: input.city ?? "" }, input.parent ? firstWord(input.playerName) : undefined))] : [emailNote(PLAYER_RECOVERY_LINE)];
  if (input.parent) {
    const player = firstWord(input.playerName) || bodyLine(input.playerName) || "The player";
    const blocks = [
      emailParagraph(`${player} has been accepted onto the FUTXPERFORM ${program} Program. Their Acceptance Letter is attached. ${PAYMENT_METHOD_LINE}`),
      ...(login ? [emailParagraph(`You have your own parent login, separate from ${possessive(input.playerName)}. Set your password to see payments, progress and each step of the program.`), emailButton(login, SET_PASSWORD_BUTTON)] : [emailButton(signIn, SIGN_IN_BUTTON)]),
      ...note, rows,
    ];
    return { to: input.to, subject: namedLetterSubject(input.playerName), ...renderEmail({ preheader: "Your parent login is ready.", logoUrl: emailLogoUrl(signIn), label: LETTER_LABEL, headline: `${player} has been accepted.`, blocks }) };
  }
  if (input.copy) {
    const player = bodyLine(input.playerName) || "The player";
    const blocks = [
      emailParagraph(`${player} has been accepted onto the FUTXPERFORM ${program} Program, and you're listed as the person paying. A copy of the Acceptance Letter is attached.`),
      emailParagraph(`${PAYMENT_METHOD_LINE} The payment screen shows the amount, our bank details and the reference to use.`),
      emailButton(signIn, "Open the payment screen"), emailNote(PAYER_RECOVERY_LINE), rows,
    ];
    return { to: input.to, subject: namedLetterSubject(input.playerName), ...renderEmail({ preheader: "You are listed as the payer.", logoUrl: emailLogoUrl(signIn), label: LETTER_LABEL, headline: "You're listed as the payer.", blocks }) };
  }
  const pay = paidInParts(input) ? "make your first payment" : "complete your payment";
  const blocks = [
    emailParagraph(`After your strategy call, we've accepted you onto the FUTXPERFORM ${program} Program. Not every player we speak to gets this letter.`),
    emailParagraph(login ? `Your Acceptance Letter is attached. Open your Player Portal, set your password and ${pay} to secure your place. ${PAYMENT_METHOD_LINE}` : `Your Acceptance Letter is attached. Sign in to your Player Portal and ${pay} to secure your place. ${PAYMENT_METHOD_LINE}`),
    login ? emailButton(login, OPEN_PORTAL_BUTTON) : emailButton(signIn, SIGN_IN_BUTTON),
    ...note, rows,
  ];
  return { to: input.to, subject: playerLetterSubject(first), ...renderEmail({ preheader: "You have been accepted. Your letter is attached.", logoUrl: emailLogoUrl(signIn), label: LETTER_LABEL, headline: first ? `${first}, you've been accepted.` : "You've been accepted.", blocks }) };
}
const LETTER_LABEL = "Letter of acceptance";

/* ---------- Email 27: Updated Acceptance Letter (issue #337, PR D) ---------- */

export const UPDATED_LETTER_SUBJECT = "Your updated Acceptance Letter";
/** The player's subject ("Ana, your updated Acceptance Letter"); the payer's and the parent's name the player ("Ana's updated Acceptance Letter"). No amount, reference or file name. */
export const updatedLetterSubject = (playerName: string, copy: boolean) => {
  const name = firstWord(playerName);
  return !name ? UPDATED_LETTER_SUBJECT : copy ? `${name}'s updated Acceptance Letter` : `${name}, your updated Acceptance Letter`;
};
/** The summary's "Payment" row: "In full", "Split, €1,600.00 now and €1,000.00 later", or the Custom schedule. */
export function updatedPaymentText(plan: Pick<LetterPlan, "paymentOption" | "btPriceMinor" | "splitFirstMinor" | "splitSecondMinor" | "schedule">): string {
  if (plan.schedule?.length) return `${plan.schedule.length} payments: ${scheduleText(plan.schedule, playerDate)}`;
  if (plan.paymentOption === "split" && plan.splitFirstMinor && plan.splitSecondMinor) return `Split, ${euro(plan.splitFirstMinor)} now and ${euro(plan.splitSecondMinor)} later`;
  return "In full";
}
/** A plan version's total as `fullToSplitTotals` reads it (the stored `plan_versions.values_json`). */
export type VersionTotal = { paymentOption?: unknown; btPriceMinor?: unknown; schedule?: readonly unknown[] | null };
/**
 * Issue #449 (R2 §5.2, "Full to split"): the old and the new total of a change from paying in full to a split, each in the agreed currency (`money`, EUR by default), from the two
 * stored plan versions: "€2,500.00 in full" and "€2,600.00 in 2 payments" (a Custom plan counts its instalments). Null for any other change, or when a total is missing or not a
 * whole positive amount, so no "NaN" or "undefined" reaches the player.
 */
export function fullToSplitTotals(before: VersionTotal | null | undefined, after: VersionTotal | null | undefined, money: (eurMinor: number) => string = euro): { before: string; now: string } | null {
  if (!before || !after || before.paymentOption !== "full" || after.paymentOption !== "split") return null;
  const from = before.btPriceMinor, to = after.btPriceMinor;
  if (typeof from !== "number" || typeof to !== "number" || !amountMinorOk(from) || !amountMinorOk(to)) return null;
  const parts = Array.isArray(after.schedule) && after.schedule.length > 1 ? after.schedule.length : 2;
  return { before: `${money(from)} in full`, now: `${money(to)} in ${parts} payments` };
}
/** Issue #449: the payment screen's note after a full-to-split change, until the first payment is sent. */
export const planChangedNote = (totals: { before: string; now: string }) => `Your plan changed from ${totals.before} to ${totals.now}.`;

/**
 * Email 27 (PRD section 8, design 27): a closer or an admin changed the plan before payment; the new letter PDF is attached by the caller. The summary shows the program, the payment,
 * the investment and the place-held date, which does not change. `copy`: the payer's or the parent's version, which names the player. Issue #449: `totals`, on a change from
 * paying in full to a split, adds "Before" and "Now" rows with the old and the new total (`fullToSplitTotals`); without it, the summary is as before.
 */
export function updatedLetterMail(input: { to: string; playerName: string; copy: boolean; program: string; payment: string; investment: string; heldUntilOn: string; baseUrl: string; totals?: { before: string; now: string } | null }): Mail {
  const signIn = new URL("/login", input.baseUrl).href, first = firstWord(input.playerName);
  const blocks = input.copy ? [
    emailParagraph(`${capital(possessive(input.playerName))} plan has changed, so the updated Acceptance Letter is attached. It replaces the earlier version, which no longer applies. The offer deadline stays the same.`),
    emailButton(signIn, "Open the payment screen"),
  ] : [
    emailParagraph("Your plan has changed, so your updated Acceptance Letter is attached. It replaces the earlier version, which no longer applies. Your offer deadline stays the same."),
    emailButton(signIn, OPEN_PORTAL_BUTTON),
  ];
  const totals: EmailRow[] = input.totals ? [["Before", input.totals.before], ["Now", input.totals.now]] : [];
  blocks.push(emailRows([...totals, ["Program", input.program], ["Payment", input.payment], ["Investment", input.investment], ["Place held until", playerDate(input.heldUntilOn), true]]));
  const headline = input.copy ? `${capital(possessive(input.playerName))} updated Acceptance Letter.` : first ? `${first}, your updated Acceptance Letter.` : "Your updated Acceptance Letter.";
  return { to: input.to, subject: updatedLetterSubject(input.playerName, input.copy), ...renderEmail({ preheader: "Your plan has changed. The new letter is attached.", logoUrl: emailLogoUrl(signIn), label: "Updated letter", headline, blocks }) };
}

/** The invitation lead for a new-flow player: the account exists before any payment, so it must not say "approved". */
export const SETUP_INVITE_INTRO = "Set your password to open your Player Portal and complete your payment.";

/** Issue #337 (design 16): "Ana, you're in"; without a name, "You're in". */
export const YOURE_IN_SUBJECT = "You're in";
/** Issue #177: the player's welcome line on the You're in screen (components/youre-in.tsx). */
export const YOURE_IN_WELCOME = "We received your payment. Welcome to FUTXPERFORM.";
export const START_PROFILE_BUTTON = "Start your profile";
export const START_PROFILE_PATH = "/player/home";
/** Issue #177: what happens in the next 2 business days, on the You're in screen (components/youre-in.tsx). */
export const NEXT_TWO_DAYS_TITLE = "Your next 2 business days";
export const NEXT_TWO_DAYS: readonly string[] = [
  "Our team opens your player file and starts work on your program.",
  "Start your profile in the portal: your CV details first, then your highlight video.",
  "If we need anything from you, we message you here in the portal.",
];
/** Issue #337 (design 16): what to do now, in the You're in email. */
export const YOURE_IN_STEPS: readonly string[] = [
  "Fill in your CV details in your portal.",
  "Upload your footage for your highlight video. Watch the short filming guide first.",
  "Check your portal Messages. That is where we contact you.",
];
export const PARENT_PACK_LINE = "Your child's Welcome Pack is attached";
export const PLAYER_PACK_LINE = "Your Welcome Pack is attached: read it before your first week.";
/**
 * "You're in" at Funds received. `copy` is the separate payer's copy: no Welcome Pack (issue #307). `parent` is the parent's version (Gap 7). Issue #307: the pack is ATTACHED by the
 * caller to the player's and the parent's emails (`packAttached`: the body says so); no email carries a pack link. Issue #337: designs 16 (player), 17 (parent) and 18 (payer);
 * `program` and `reference` fill the summary when the caller has them.
 */
export function youreInMail(input: { to: string; playerName: string; copy: boolean; baseUrl: string; packAttached?: boolean; parent?: boolean; program?: string; reference?: string }): Mail {
  const first = firstWord(input.playerName), label = "Payment received";
  const program: EmailRow[] = input.program ? [["Program", input.program]] : [], reference: EmailRow[] = input.reference ? [["Reference", input.reference]] : [];
  if (input.parent) {
    const name = first || bodyLine(input.playerName) || "The player";
    const page = new URL("/parent", input.baseUrl).href;
    const blocks = [
      emailParagraph(`We've received the payment. ${name} now completes their steps in the portal, and our team starts setting them up within 2 business days of them submitting.${input.packAttached ? " The Welcome Pack is attached so you can follow each step with them." : ""}`),
      emailParagraph("Your parent page shows payments, progress and status."),
      emailButton(page, "Open your parent page"), ...(program.length ? [emailRows(program)] : []),
    ];
    return { to: input.to, subject: `${name} is in`, ...renderEmail({ preheader: "The payment is confirmed.", logoUrl: emailLogoUrl(page), label, headline: `${name} is in.`, blocks }) };
  }
  if (input.copy) {
    const full = bodyLine(input.playerName) || "the player";
    const portal = new URL("/login", input.baseUrl).href;
    const blocks = [
      emailParagraph(`We've received your payment for ${full}. ${capital(first || "the player")} now completes their steps in the Player Portal, and our team starts setting them up within 2 business days of them submitting.`),
      emailLink(portal, "Open the portal"),
      ...(input.program || input.reference ? [emailRows([["Player", full], ...program, ...reference])] : []),
    ];
    return { to: input.to, subject: first ? `Payment received for ${first}` : "Payment received", ...renderEmail({ preheader: "Thank you, the payment is confirmed.", logoUrl: emailLogoUrl(portal), label, headline: "Thank you, the payment is confirmed.", blocks }) };
  }
  const start = new URL(START_PROFILE_PATH, input.baseUrl).href;
  const blocks = [
    emailParagraph("Your payment is confirmed. Complete your steps below in your portal. Our team starts setting you up within 2 business days of you submitting them."),
    emailSteps(YOURE_IN_STEPS), emailButton(start, START_PROFILE_BUTTON),
    ...(input.packAttached ? [emailParagraph("Your Welcome Pack is attached.")] : []),
    ...(program.length || reference.length ? [emailRows([...program, ...reference])] : []),
  ];
  return { to: input.to, subject: subjectFor(input.playerName, "you're in"), ...renderEmail({ preheader: "Your payment is confirmed.", logoUrl: emailLogoUrl(start), label, headline: headlineFor(input.playerName, "you're in"), blocks }) };
}

export const WELCOME_PACK_SUBJECT = "Your FUTXPERFORM Welcome Pack";
/**
 * Issue #307: the short Welcome Pack email (the pack ATTACHED by the caller). Issue #602 (R3.1 spec 6.3): SWITCHED OFF, nothing sends it (the pack goes attached to 16, 17 and the parent
 * set-password email); the template stays in case it is needed later, and `mail-samples` lists it as off. No link to the pack. Not in the issue #337 design: the Black Card look, today's words.
 */
export function welcomePackMail(input: { to: string; playerName: string; parent: boolean; baseUrl: string }): Mail {
  const name = bodyLine(input.playerName) || "there", first = firstWord(input.playerName);
  const page = new URL(input.parent ? "/parent" : "/login", input.baseUrl).href;
  const lead = input.parent ? `${PARENT_PACK_LINE}. Its steps are ${name}'s steps, so you can follow along.` : PLAYER_PACK_LINE;
  const button = input.parent ? "Open your parent page" : "Open the portal";
  const headline = input.parent ? `${name}'s Welcome Pack` : first ? `${first}, your Welcome Pack` : "Your Welcome Pack";
  return { to: input.to, subject: WELCOME_PACK_SUBJECT, ...renderEmail({ preheader: "Your FUTXPERFORM Welcome Pack is attached.", logoUrl: emailLogoUrl(page), headline, blocks: [emailParagraph(lead), emailButton(page, button)] }) };
}

/** Issue #337 (design 11): "Ana, we need a new proof of payment". */
export const PROOF_REJECTED_SUBJECT = "We need a new proof of payment";
/** The reviewer's reason as a sentence (a full stop added when it has none). */
const sentence = (value: string) => { const line = bodyLine(value); return line && !/[.!?]$/.test(line) ? `${line}.` : line; };
/** Issue #502 (PR B): `parent` is the mail to the linked parent who sent the proof on /parent: the same reason, the parent page as the link. */
export function proofRejectedMail(input: { to: string; playerName: string; reason: string; baseUrl: string; parent?: boolean }): Mail {
  const link = new URL(input.parent ? "/parent" : "/player/payment", input.baseUrl).href;
  const reason = sentence(input.reason);
  const blocks = [
    emailParagraph(`We checked the proof you sent and couldn't confirm your payment.${reason ? ` ${reason}` : ""}`),
    emailParagraph(`Upload a new proof in your ${input.parent ? "parent page" : "portal"}. If anything about your payment looks wrong, email ${EMAIL_SUPPORT_ADDRESS} before contacting your bank.`),
    emailButton(link, input.parent ? "Open your parent page" : "Open your payment screen"),
  ];
  return { to: input.to, subject: subjectFor(input.playerName, "we need a new proof of payment"), ...renderEmail({ preheader: "We could not confirm your payment.", logoUrl: emailLogoUrl(link), label: "Payment check", headline: headlineFor(input.playerName, "we need a new proof of payment"), blocks }) };
}
/**
 * Alerts to the funds reviewers (item 16): a proof to check, a split to approve, a card request to review (plan 2). No amount, reference or file name in the subject. Not in the
 * issue #337 design: the staff Black Card (no sign-off, no support line), today's words, the subject as the headline.
 */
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
  return { to: input.to, subject, ...renderEmail({ preheader: lead, logoUrl: emailLogoUrl(input.reviewUrl), headline: subject, staff: true, blocks: [emailParagraph(lead), emailButton(input.reviewUrl, label), emailNote(note)] }) };
}

/** Issue #506: the subject of the email to the funds approvers for an unmatched Airwallex deposit. */
export const UNMATCHED_DEPOSIT_SUBJECT = "Unmatched Airwallex deposit to check";
/**
 * Issue #506 (build-note decision 2): one email per unmatched Airwallex deposit to each funds approver. It holds the amount, the date and the reference only (no payer name,
 * no account details), and links to the Payment tasks page where the deposit is matched by hand.
 */
export function unmatchedDepositMail(input: { to: string; amount: string; date: string; reference: string; tasksUrl: string }): Mail {
  const reference = bodyLine(input.reference).slice(0, 140) || "No reference";
  const lead = "A deposit reached the Airwallex account but matches no player with a payment due, or several. It is waiting as a Payment task.";
  return { to: input.to, subject: UNMATCHED_DEPOSIT_SUBJECT, ...renderEmail({ preheader: lead, logoUrl: emailLogoUrl(input.tasksUrl), headline: UNMATCHED_DEPOSIT_SUBJECT, staff: true,
    blocks: [emailParagraph(lead), emailRows([["Amount", input.amount], ["Date", input.date], ["Reference", reference, true]]), emailButton(input.tasksUrl, "Open Payment tasks")] }) };
}

/*
 * Card mails to the player (plan 2; issue #180: no card on request, a funds reviewer may issue a card link). These are card screens under the wording rule: they may name card, never
 * "extra" or "5% more". Issue #596: the card price is the program price of the payment, the same as a bank transfer (no card fee).
 * Issue #337: designs 13, 14 and 15.
 */
export const CARD_LINK_SUBJECT = "Your FUTXPERFORM card payment link";
export const CARD_DECLINED_SUBJECT = "About your card payment request";
export const CARD_RETURNED_SUBJECT = "Your payment by bank transfer";
/** Issue #596 (spec 5.4): what the card payment covers, as email 13 words it. A card link is for the whole program, or for the first or second payment of a split. */
export const CARD_COVERS = { program: "your program in full", first: "your first payment", second: "your second payment" } as const;
/**
 * Email 13, card link issued (spec 5.4): the team set the link up after the family asked them directly, and the amount is the program amount for that payment, the same price as a
 * bank transfer. `requested` is the retired "13 card link request" (4.5: there is no request button any more): the template is kept for the preview, switched off, and the portal never
 * sends it. `price` is the amount of that payment, `covers` what it pays.
 */
export function cardLinkMail(input: { to: string; playerName: string; price: string; invoiceUrl: string; baseUrl: string; requested: boolean; covers: keyof typeof CARD_COVERS; program?: string }): Mail {
  const screen = new URL("/player/payment", input.baseUrl).href;
  const blocks = [
    emailParagraph(`${input.requested ? "You asked to pay by card, so we've set up" : "As discussed, we've set up"} a secure card payment of ${input.price}. It covers ${CARD_COVERS[input.covers]} and is the same price as bank transfer.`),
    emailParagraph("We confirm your place as soon as the payment shows. The link is also on your payment screen."),
    emailButton(input.invoiceUrl, "Pay by card"), emailLink(screen, "Open your payment screen"),
    emailRows([...(input.program ? [["Program", input.program] as EmailRow] : []), ["Amount", input.price]]),
  ];
  return { to: input.to, subject: CARD_LINK_SUBJECT, ...renderEmail({ preheader: "Pay securely by card.", logoUrl: emailLogoUrl(screen), label: "Card payment", headline: "Your card payment link is ready.", blocks }) };
}
/** Issue #361: the email carries only the written sentence of the reason the admin picked (lib/card-decline.ts); the admin's note is never in it. */
export function cardDeclinedMail(input: { to: string; playerName: string; reason: CardDeclineReason; baseUrl: string }): Mail {
  const screen = new URL("/player/payment", input.baseUrl).href;
  const blocks = [
    emailParagraph(cardDeclineSentence(input.reason)),
    emailParagraph("Your bank transfer payment screen is open again with the same payment option and reference."),
    emailButton(screen, "Open your payment screen"),
  ];
  return { to: input.to, subject: CARD_DECLINED_SUBJECT, ...renderEmail({ preheader: "Your bank transfer screen is open again.", logoUrl: emailLogoUrl(screen), label: "Card payment", headline: "About your card payment request.", blocks }) };
}
export function cardReturnedMail(input: { to: string; playerName: string; baseUrl: string }): Mail {
  const screen = new URL("/player/payment", input.baseUrl).href;
  const blocks = [emailParagraph("As agreed, you'll pay by bank transfer. Your payment screen shows our bank details, your payment option and your reference."), emailButton(screen, "Open your payment screen")];
  return { to: input.to, subject: CARD_RETURNED_SUBJECT, ...renderEmail({ preheader: "Your payment screen is ready.", logoUrl: emailLogoUrl(screen), label: "Payment", headline: "You'll pay by bank transfer.", blocks }) };
}

/*
 * Phase 3: reminders to the payer (To confirm items 5 and 9) and flags to staff (items 5, 15, 16, 10). Reminders follow the wording rule with no card mention: they also go out in
 * Card requested and Card link sent, so they point to the payment screen without naming the method. Staff flags may name card (they are not player copy).
 * Issue #337: the 1d and 3d reminders are design 10, the expiry reminder design 24 (today's recipient and send window), the second-payment reminders design 29 (all 3 send times).
 */
/** Issue #361: the job sends `second_7d`, `second_1d` and (issue #758, every 3 days after the video) `second_3d` only; `second_2d` and `second_due` stay for reminders already logged (and their WhatsApp retries). */
export type ReminderKind = "1d" | "3d" | "expiry" | "second_7d" | "second_1d" | "second_2d" | "second_due" | "second_3d";
/** Review round 6, item 2: the expiry reminder goes out in the last 24 hours. It names the date, or says "today" when `today` (the business-time-zone date it is sent) is the expiry date. */
export const expiryWhen = (date: string, today?: string) => today === date ? `today, ${playerDate(date)}` : playerDate(date);
/** The subject of a reminder: `payer` is a separate payer, so the subject names the player. */
export function reminderSubject(kind: ReminderKind, date: string, playerName = "", payer = false, late = false): string {
  if (kind === "expiry") return "Your FUTXPERFORM offer ends soon";
  const owner = payer ? possessive(playerName) : "your";
  if (kind.startsWith("second_")) return `${capital(owner)} second FUTXPERFORM payment ${late ? "was" : "is"} due ${playerDate(date)}`;
  return `${capital(owner)} FUTXPERFORM place is waiting`;
}
/** Issue #337 (design 29, with the PRD rule): requests stop only once the second payment is overdue (server/opportunity-requests.ts). */
export const SECOND_PAYMENT_REQUESTS_LINE = "If this payment becomes overdue, opportunity requests are paused until it is paid.";
/**
 * `deadline` (issue #152): a timed offer's exact time and zone ("Tuesday 17 November 2026, 18:00 Europe/London"); it replaces the end-of-day wording. Date-only plans leave it out.
 * `payer`: a separate payer (the player's name in place of "your"). `reference` and `program` fill the summary and the expiry line when the caller has them.
 */
export function payerReminderMail(input: { to: string; kind: ReminderKind; playerName: string; payer: boolean; amount: string; date: string; baseUrl: string; today?: string; deadline?: string; reference?: string; program?: string }): Mail {
  const link = new URL("/player/payment", input.baseUrl).href;
  // Issue #758: the 3-day reminders go on after the due date, so the wording says it is past.
  const late = input.kind === "second_3d" && !!input.today && input.date < input.today;
  const subject = reminderSubject(input.kind, input.date, input.playerName, input.payer, late);
  const reference: EmailRow[] = input.reference ? [["Reference", input.reference]] : [];
  const whose = input.payer ? possessive(input.playerName) : "your";
  if (input.kind.startsWith("second_")) {
    const due = playerDate(input.date), is = late ? "was" : "is";
    const blocks = [
      emailParagraph(input.payer
        ? `${capital(whose)} second payment of ${input.amount} ${is} due on ${due}. Pay by bank transfer with the same reference as the first payment and upload the proof in the portal.`
        : `Your second payment of ${input.amount} ${is} due on ${due}. Pay by bank transfer with your reference and upload the proof in your portal.`),
      emailParagraph(late ? "Opportunity requests are paused until it's paid." : SECOND_PAYMENT_REQUESTS_LINE), emailButton(link, input.payer ? "Open the payment screen" : "Open your payment screen"),
      emailRows([["Amount", input.amount], ...reference, ["Due", due, true]]),
    ];
    return { to: input.to, subject, ...renderEmail({ preheader: "Pay by bank transfer with your reference.", logoUrl: emailLogoUrl(link), label: "Second payment", headline: input.kind === "second_1d" ? `${capital(whose)} second payment is due tomorrow.` : input.kind === "second_7d" ? `${capital(whose)} second payment is due in 7 days.` : `${capital(whose)} second payment is ${late ? "overdue" : "due soon"}.`, blocks }) };
  }
  if (input.kind === "expiry") {
    const until = input.deadline ?? `the end of ${expiryWhen(input.date, input.today)}`;
    const place = `${input.payer ? capital(whose) : `${firstWord(input.playerName) ? `${firstWord(input.playerName)}, your` : "Your"}`} place${input.program ? ` on the ${input.program} Program` : ""} is held until ${until}.`;
    const blocks = [
      emailParagraph(`${place} Complete ${input.payer ? "the" : "your"} payment before then to secure it.`),
      emailButton(link, input.payer ? "Complete the payment" : "Complete your payment"),
      emailRows([["Amount", input.amount], ...reference, ["Held until", playerDate(input.date), true]]),
    ];
    return { to: input.to, subject, ...renderEmail({ preheader: "Complete your payment to secure it.", logoUrl: emailLogoUrl(link), label: "Place held", headline: `${capital(whose)} place is held until ${until}.`, blocks }) };
  }
  const before = input.deadline ?? playerDate(input.date);
  const blocks = [
    emailParagraph(`Complete the payment of ${input.amount} before ${before} to secure ${input.payer ? possessive(input.playerName) : "your"} place. The payment screen shows our bank details and the reference to use.`),
    emailButton(link, "Open the payment screen"),
    emailRows([["Amount", input.amount], ...reference, ["Pay before", playerDate(input.date), true]]),
    emailNote(`If anything about the payment looks wrong, email ${EMAIL_SUPPORT_ADDRESS} before contacting your bank.`),
  ];
  return { to: input.to, subject, ...renderEmail({ preheader: "Complete the payment to secure the place.", logoUrl: emailLogoUrl(link), label: "Payment reminder", headline: `${capital(whose)} place is waiting.`, blocks }) };
}

/**
 * Issue #599 (R3.1 spec 8.2): the second payment overdue email, the day after its due date, to the player and the payer (the payer's copy only when someone else pays). Spec
 * copy word for word. `amount` is what is still due on the payment, `dueOn` its due date (YYYY-MM-DD). Opportunity requests are already paused: this tells them why.
 */
export function secondPaymentOverdueMail(input: { to: string; playerName: string; payer: boolean; amount: string; dueOn: string; reference?: string; baseUrl: string }): Mail {
  const link = new URL("/player/payment", input.baseUrl).href, due = playerDate(input.dueOn);
  const rows: EmailRow[] = [["Amount", input.amount], ...(input.reference ? [["Reference", input.reference] as EmailRow] : []), ["Was due", due, true]];
  const body = input.payer
    ? `${capital(possessive(input.playerName))} second payment of ${input.amount} was due on ${due}. Opportunity requests are paused until it's paid. Pay by bank transfer with the same reference as the first payment and upload the proof on the payment screen.`
    : `Your second payment of ${input.amount} was due on ${due}. Opportunity requests are paused until it's paid. Pay by bank transfer with your reference and upload the proof in your portal.`;
  const headline = input.payer ? `${capital(possessive(input.playerName))} second payment is overdue.` : headlineFor(input.playerName, "your second payment is overdue");
  const subject = input.payer ? `${capital(possessive(input.playerName))} second payment is overdue` : subjectFor(input.playerName, "your second payment is overdue");
  return { to: input.to, subject, ...renderEmail({ preheader: "Opportunity requests are paused until it's paid.", logoUrl: emailLogoUrl(link), label: "Second payment", headline,
    blocks: [emailParagraph(body), emailButton(link, input.payer ? "Open the payment screen" : "Open your payment screen"), emailRows(rows)] }) };
}

/*
 * Issue #337, PR B (PRD section 8): the offer and payment emails the portal sends from this release. Each goes once per event and recipient (server/mail-once.ts). `copy` is
 * the payer's or the parent's version: it names the player ("Ana's offer") where the player's own version says "your".
 */
export const OFFER_ENDED_SUBJECT = "Your FUTXPERFORM offer has ended";
/** PRD section 8: email 26's subject; it states today's reopen deadline, never "24 hours". */
export const OFFER_REOPENED_SUBJECT = "Your FUTXPERFORM offer is open again";
/** Today's reopen rule (`reopenDeadline` in lib/letter-fields.ts): 23:59 the day after the reopen, in the player's time zone, worded as spec 3.3 says. Not "24 hours". */
export const REOPEN_HOLD_RULE = `until 23:59 the day after the reopen, ${PLAYER_TIME_WORDS}`;
export const ASK_TO_REOPEN_BUTTON = "Ask to reopen";

/**
 * Email 25, offer ended. `endedOn`: the deadline's day as the reminders word it. `canReopen`: the player can still ask for the one reopen (`reopenState` is "available"); without
 * it the email has no reopen button and no reopen offer. Only the player's version has the button (only the player can ask, from their payment screen). `city`: the city of the zone
 * the reopen deadline runs in (the player's country), for a copy's "{first name}'s time ({city})". `parent` (spec 8.1): the linked parent's own wording, with the parent page button
 * while a reopen is allowed and none otherwise.
 */
export function offerEndedMail(input: { to: string; playerName: string; copy: boolean; parent?: boolean; endedOn: string; canReopen: boolean; city: string; baseUrl: string }): Mail {
  const link = new URL(input.parent ? "/parent" : "/player/payment", input.baseUrl).href, first = firstWord(input.playerName);
  const blocks = input.parent ? [
    emailParagraph(`The place held in ${possessive(input.playerName)} Acceptance Letter ended on ${input.endedOn}. ${input.canReopen
      ? `${capital(first || "the player")} can ask to reopen it once from their portal. If they do, the place and price are held until 23:59 the next day, ${copyTimeWords(first, input.city)}.`
      : `It can't be reopened from the portal. To talk about ${possessive(input.playerName)} place, email ${EMAIL_SUPPORT_ADDRESS}.`}`),
    ...(input.canReopen ? [emailButton(link, "Open your parent page")] : []),
  ] : input.copy ? [
    emailParagraph(`The offer in ${possessive(input.playerName)} Acceptance Letter ended on ${input.endedOn}.`),
    emailParagraph(input.canReopen
      ? `${capital(first || "the player")} can ask to reopen it once from their portal. If they do, the place and price are held until 23:59 the day after the reopen, ${copyTimeWords(first, input.city)}.`
      : `The offer can't be reopened from the portal. To talk about the place, speak with the team at ${EMAIL_SUPPORT_ADDRESS}.`),
  ] : [
    emailParagraph(`The offer in your Acceptance Letter ended on ${input.endedOn}, so your place is no longer held.`),
    ...(input.canReopen
      ? [emailParagraph(`You can ask to reopen it once from your portal. If you do, your place and price are held ${REOPEN_HOLD_RULE}.`), emailButton(link, ASK_TO_REOPEN_BUTTON)]
      : [emailParagraph(`Your offer can't be reopened from your portal. To talk about your place, speak with the team at ${EMAIL_SUPPORT_ADDRESS}.`)]),
  ];
  const headline = input.copy ? `${capital(possessive(input.playerName))} offer has ended.` : "Your offer has ended.";
  const preheader = input.canReopen ? (input.copy ? "It can be reopened once." : "You can ask to reopen it once.") : "Speak with the team about the place.";
  return { to: input.to, subject: OFFER_ENDED_SUBJECT, ...renderEmail({ preheader, logoUrl: emailLogoUrl(link), label: "Offer ended", headline, blocks }) };
}

/** Email 26, offer reopened. `deadline`: the new deadline as worded for this recipient; `deadlineOn`: its day (YYYY-MM-DD) for the summary. */
export function offerReopenedMail(input: { to: string; playerName: string; copy: boolean; deadline: string; deadlineOn: string; amount: string; reference?: string; baseUrl: string }): Mail {
  const link = new URL("/player/payment", input.baseUrl).href;
  const blocks = [
    emailParagraph(`Same program, same price. Complete ${input.copy ? "the" : "your"} payment before ${input.deadline}.`),
    emailParagraph(`If this offer ends too, it won't reopen automatically and ${input.copy ? `${firstWord(input.playerName) || "the player"} will` : "you'll"} need to speak with the team.`),
    emailButton(link, input.copy ? "Complete the payment" : "Complete your payment"),
    emailRows([["Amount", input.amount], ...(input.reference ? [["Reference", input.reference] as EmailRow] : []), ["Open until", playerDate(input.deadlineOn), true]]),
  ];
  const headline = input.copy ? `${capital(possessive(input.playerName))} offer is open again.` : "Your offer is open again.";
  return { to: input.to, subject: OFFER_REOPENED_SUBJECT, ...renderEmail({ preheader: "Same program, same price.", logoUrl: emailLogoUrl(link), label: "Offer reopened", headline, blocks }) };
}

/** Issue #594 (R3.1 spec 5.8): the line under the body of email 28, for every recipient. */
export const SMALL_BALANCE_TIP = "To avoid another shortfall, send it in the currency shown on your payment screen and choose the option where you pay the transfer fees (often called OUR).";
/**
 * Email 28, small balance due. It goes out at once when a bank transfer is short by more than the tolerance (issue #594, spec 4.3), to the player and the payer. `received`: what has
 * been recorded for this instalment (EUR value), `balance` what is still due on it. `converted`: the payment came in another currency (the player's body says so). `later`: a later
 * instalment, whose place is already confirmed (PRD section 8: no "we'll confirm your place").
 */
export function smallBalanceMail(input: { to: string; playerName: string; payer: boolean; due: string; received: string; balance: string; reference?: string; converted: boolean; later: boolean; baseUrl: string }): Mail {
  const link = new URL("/player/payment", input.baseUrl).href, first = firstWord(input.playerName);
  const lead = input.payer
    ? `The payment for ${first || "the player"} arrived, but after currency conversion or bank fees it came to ${input.received}. Send the remaining ${input.balance} with the same reference${input.later ? "." : " and we'll confirm the place."}`
    : `${first ? `${first}, your` : "Your"} payment arrived, but ${input.converted ? "after currency conversion " : ""}it came to ${input.received}. Send the remaining ${input.balance} with the same reference${input.later ? "." : " and we'll confirm your place."}`;
  const blocks = [
    emailParagraph(lead), emailParagraph(SMALL_BALANCE_TIP), emailButton(link, "Pay the balance"),
    emailRows([["Due", input.due], ["Received", input.received], ["Balance due", input.balance, true], ...(input.reference ? [["Reference", input.reference] as EmailRow] : [])]),
  ];
  const subject = input.payer ? (first ? `A small balance is due for ${first}` : "A small balance is due") : subjectFor(input.playerName, "a small balance is due");
  return { to: input.to, subject, ...renderEmail({ preheader: "The payment arrived slightly short.", logoUrl: emailLogoUrl(link), label: "Balance due", headline: "A small balance is due.", blocks }) };
}

/** PRD section 8: email 30's line about opportunities (in place of "You can now request any opportunity in your portal"). */
/** Issue #601 (R3.1 spec 5.8): the line of a Custom plan's final payment, and the payer's version of it. */
export const FULLY_PAID_NEXT_STEPS_LINE = "Open your portal to see your next steps.";
/**
 * Email 30, fully paid: the last instalment recorded in full. `final`: a Custom plan whose last instalment is 3 or later ("your final payment"); else a two-payment split
 * ("your second payment"). `paid`: the total recorded for the plan.
 */
export function fullyPaidMail(input: { to: string; playerName: string; payer: boolean; final: boolean; paid: string; program?: string; reference?: string; baseUrl: string }): Mail {
  const which = input.final ? "final" : "second", first = firstWord(input.playerName);
  const link = new URL(input.payer ? "/login" : "/player/home", input.baseUrl).href;
  const rows: EmailRow[] = [...(input.program ? [["Program", input.program] as EmailRow] : []), ["Paid in total", input.paid], ...(input.reference ? [["Reference", input.reference] as EmailRow] : [])];
  if (input.payer) {
    const blocks = [
      emailParagraph(`We've received your ${which} payment for ${bodyLine(input.playerName) || "the player"}, so the program is fully paid. ${capital(first || "the player")} can follow the next steps in their Player Portal.`),
      emailLink(link, "Open the portal"), emailRows(rows),
    ];
    return { to: input.to, subject: first ? `${first} is fully paid` : "The program is fully paid", ...renderEmail({ preheader: "The program is fully paid.", logoUrl: emailLogoUrl(link), label: "Payment received", headline: first ? `${first} is fully paid.` : "The program is fully paid.", blocks }) };
  }
  const blocks = [
    emailParagraph(`We've received your ${which} payment, so your program is fully paid. ${FULLY_PAID_NEXT_STEPS_LINE}`),
    emailButton(link, OPEN_PORTAL_BUTTON), emailRows(rows),
  ];
  return { to: input.to, subject: subjectFor(input.playerName, "you're fully paid"), ...renderEmail({ preheader: "Your program is fully paid.", logoUrl: emailLogoUrl(link), label: "Payment received", headline: "You're fully paid.", blocks }) };
}

/** Who opened the payment screen for the 15-minute unpaid closer alert (issue #738). */
export type PaymentScreenViewer = "player" | "guardian";
/** Issue #592: the six admin flags (lib/admin-flags.ts) use the same notice and email, titled "<spec title>: <name>". */
export type FlagKind = "check" | "funds" | "card" | "closer" | "expired_invoice" | "second_expiry" | "payment_screen_unpaid" | AdminFlagKind;
export const FLAG_TITLE: Record<FlagKind, (name: string, seq?: number) => string> = {
  ...(Object.fromEntries(ADMIN_FLAG_KINDS.map(kind => [kind, (name: string) => `${ADMIN_FLAG_LABEL[kind]}: ${name}`])) as Record<AdminFlagKind, (name: string) => string>),
  check: (name, seq) => `${(seq ?? 1) > 2 ? `Instalment ${seq} proof` : seq === 2 ? "Second payment proof" : "Proof"} not checked in 24 hours: ${name}`,
  funds: (name, seq) => `${(seq ?? 1) > 2 ? `Instalment ${seq}` : seq === 2 ? "Second payment" : "Funds"} not received 3 days after the proof: ${name}`,
  card: name => `Card request not acted on in 12 hours: ${name}`,
  closer: name => `Offer ends in 24 hours with no payment: ${name}`,
  expired_invoice: name => `Offer expired with an open card link: ${name}`,
  second_expiry: name => `Offer ended a second time: ${name}`,
  payment_screen_unpaid: name => `${name} opened the payment screen and hasn't paid yet`,
};
export const FLAG_BODY: Record<FlagKind, string> = {
  ...ADMIN_FLAG_BODY,
  check: "Open the proof and select Proof checked, or reject it with a reason.",
  funds: "Check the bank for the payment reference. Record the payment when it arrives, or contact the player.",
  card: "This card request is from before card payment stopped being available on request. Decline it with a reason, or approve it with a Shopify invoice link if the team agreed to it.",
  closer: "The offer ends within 24 hours. Contact the player, or set a new expiry date on the registration.",
  expired_invoice: "Cancel the unpaid Shopify invoice, then record Invoice cancelled. The portal removes the link.",
  second_expiry: "The reopened offer ended with no payment. The player cannot reopen it again. Contact the player, or set a new expiry date on the registration.",
  payment_screen_unpaid: "The player opened the payment screen over 15 minutes ago and has not uploaded proof of payment yet. Follow up while the offer is open.",
};
/** The flag title; issue #738 distinguishes when a linked parent/guardian opened the payment screen for the player. */
export const flagTitle = (kind: FlagKind, name: string, options?: { seq?: number; viewer?: PaymentScreenViewer }) => kind === "payment_screen_unpaid" && options?.viewer === "guardian"
  ? `Parent/guardian opened the payment screen for ${name} and hasn't paid yet` : FLAG_TITLE[kind](name, options?.seq);
/** The flag body; the closer flag names the expiry date, or "today" (review round 6, item 2); a timed offer its exact time and zone (issue #152); issue #738 names player vs parent/guardian. */
export const flagBody = (kind: FlagKind, expiry?: { date: string; today: string; deadline?: string }, options?: { name?: string; viewer?: PaymentScreenViewer }) => {
  if (kind === "closer" && expiry) return `The offer ends ${expiry.deadline ? `on ${expiry.deadline}` : `at the end of ${expiryWhen(expiry.date, expiry.today)}`}. Contact the player, or set a new expiry date on the registration.`;
  if (kind === "payment_screen_unpaid") {
    const who = bodyLine(options?.name ?? "");
    if (options?.viewer === "guardian") return `A linked parent/guardian opened the payment screen for ${who || "the player"} over 15 minutes ago and has not uploaded proof of payment yet. Follow up while the offer is open.`;
    if (who) return `${who} opened the payment screen over 15 minutes ago and has not uploaded proof of payment yet. Follow up while the offer is open.`;
  }
  return FLAG_BODY[kind];
};
/** Not in the issue #337 design: the staff Black Card, today's words (the subject was already the first line; now it is the headline). */
export function staffFlagMail(input: { to: string; kind: FlagKind; playerName: string; reviewUrl: string; seq?: number; expiry?: { date: string; today: string; deadline?: string }; viewer?: PaymentScreenViewer; /** The button's words; "Open the registration" when not given (issue #592: "Open the flags"). */ open?: string }): Mail {
  const name = bodyLine(input.playerName) || "A player";
  const subject = flagTitle(input.kind, name, { seq: input.seq, viewer: input.viewer }), body = flagBody(input.kind, input.expiry, { name, viewer: input.viewer });
  return { to: input.to, subject, ...renderEmail({ preheader: subject, logoUrl: emailLogoUrl(input.reviewUrl), headline: subject, staff: true, blocks: [emailParagraph(body), emailButton(input.reviewUrl, input.open ?? "Open the registration")] }) };
}

/** Issue #176: the Confirmed Payment Invoice, with the PDF from Zoho Books attached. No reference or bank details; the amount is the one received, in its currency. Issue #337: design 12. */
export const INVOICE_SUBJECT = "Your FUTXPERFORM invoice";
/** The invoice number in the subject (design 12: "Your FUTXPERFORM invoice INV-000123"), on one line. */
export const invoiceSubject = (invoiceNumber: string | null) => { const number = bodyLine(invoiceNumber ?? ""); return number ? `${INVOICE_SUBJECT} ${number}` : INVOICE_SUBJECT; };
/**
 * The headline thanks the recipient by first name ("Thank you, Alex."; issue #361: never the full or legal name on the invoice). `name`: the recipient's name, the player's for
 * the player; only its first word prints. `date` (DD/MM/YYYY) fills the summary when the caller has it.
 */
export function invoiceMail(input: { to: string; name: string; invoiceNumber: string | null; amount: string; baseUrl: string; attachment: { filename: string; content: string }; date?: string }): Mail {
  const name = firstWord(input.name), number = bodyLine(input.invoiceNumber ?? "");
  const portal = new URL("/player/home", input.baseUrl).href;
  const blocks = [
    emailParagraph(`Your invoice for ${input.amount} is attached. Keep it for your records. If any detail on it is wrong, email ${EMAIL_SUPPORT_ADDRESS}.`),
    emailButton(portal, "Open your portal"),
    emailRows([...(number ? [["Invoice", number] as EmailRow] : []), ["Amount", input.amount], ...(input.date ? [["Date", input.date] as EmailRow] : [])]),
  ];
  return { to: input.to, subject: invoiceSubject(input.invoiceNumber), ...renderEmail({ preheader: "Your invoice is attached.", logoUrl: emailLogoUrl(portal), label: "Invoice", headline: name ? `Thank you, ${name}.` : "Thank you.", blocks }), attachments: [input.attachment] };
}

/**
 * Issue #590 (R3 4.2 and 6.2, x-package-upgraded): a player who moved to a higher program before paying gets the regenerated Acceptance Letter, attached by the caller, instead of
 * email 27. `price` is the new total; `full` says it is paid in one payment (the 6.2 copy says "in full"; a split or a Custom plan says what the total is instead).
 */
export const PACKAGE_UPGRADED_SUBJECT = "You upgraded to Two Window";
export function packageUpgradedMail(input: { to: string; playerName: string; program: string; windows: string; price: string; full: boolean; heldUntilOn: string; baseUrl: string }): Mail {
  const price = input.full ? `Your new price is ${input.price} in full, and your payment screen shows the new amount.` : `Your new price is ${input.price} in total, and your payment screen shows the new amounts.`;
  const screen = new URL("/player/payment", input.baseUrl).href;
  return { to: input.to, subject: PACKAGE_UPGRADED_SUBJECT, ...renderEmail({
    preheader: "Your updated Acceptance Letter is attached.", logoUrl: emailLogoUrl(screen), label: "Program upgraded", headline: headlineFor(input.playerName, `you've upgraded to ${input.program}`),
    blocks: [
      emailParagraph(`Your program is now ${input.program}. Your updated Acceptance Letter is attached and replaces the earlier version. ${price}`),
      emailButton(screen, "Open your payment screen"),
      emailRows([["Program", input.program], ["Windows", bodyLine(input.windows)], ["Investment", input.price], ["Place held until", playerDate(input.heldUntilOn), true]]),
    ],
  }) };
}
