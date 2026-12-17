import { can } from "./permissions";
import { formatMoney } from "./closers";
import { formatMinor } from "./payments";
import { EMAIL_SUPPORT_ADDRESS, bodyLine, emailButton, emailLogoUrl, emailNote, emailParagraph, emailRows, renderEmail } from "./email-layout";
import type { EmailRow } from "./email-layout";
import type { Mail } from "./approval-notice";
import { R3_DEFAULTS } from "./r3-settings";
import { copyTimeWords } from "./letter-fields";
import { paymentPlanLabel, whatsappNumber, withDefaults } from "./onboarding";
import type { OnboardingAnswers } from "./onboarding";

/**
 * The one-time payment link (plan 0067, rebuilt from the design of plan 0063). Pure: the rules the API and the pages share, the player's read-only details and the email.
 * The link is `APP_URL/pay/<token>`: 32 random bytes in hex, only their SHA-256 stored, one open link per submission, valid for as long as `lib/link-expiry.ts` says (issue #595, R3 4.4: to the place held date at 23:59, never under 72 hours; 30 days with no held date) or until the player uploads
 * their receipt, whichever comes first. A used, revoked, expired or unknown token all get the same words, so the page never says whether a token ever existed.
 */

/** A token as the portal makes it (`randomToken`): anything else is refused before the database is asked. */
export const PAYMENT_TOKEN = /^[a-f0-9]{64}$/;
/** The only words a player gets for a link that does not work. */
export const PAYMENT_LINK_INVALID = "This link is no longer valid. Ask the Fut x Perform team for a new one.";
export const PAYMENT_LINK_TOO_MANY = "Too many attempts. Try again later.";

/**
 * Statuses in which a link can be sent when the ledger holds no price (plan 0095, Q3: today's rule): the receipt is still to come (awaiting_payment), may be replaced (pending_review)
 * or was asked for again (changes_requested).
 */
export const PAYMENT_LINK_STATUSES = ["awaiting_payment", "pending_review", "changes_requested"] as const;
/** Statuses in which a link can be sent while something is left to pay (plan 0095): the fallback set plus approved. On Hold (rejected) never. */
export const PAYMENT_LINK_BALANCE_STATUSES = [...PAYMENT_LINK_STATUSES, "approved"] as const;
export const NOTHING_LEFT_TO_PAY = "Nothing is left to pay on this registration.";

/**
 * The balance a link asks for (plan 0095, Q6): price minus verified and Provisional payments (`unreportedMinor`), so a receipt waiting for review does not invite a second link for the
 * same money. Null when the ledger holds no price.
 */
export const linkBalanceMinor = (summary: { priceMinor: number; unreportedMinor: number }): number | null => summary.priceMinor > 0 ? summary.unreportedMinor : null;

export type SendCheck = { status: string; /** `linkBalanceMinor`; null with no ledger price. */ remainingMinor: number | null; replaced: boolean };
/** Why a link cannot be sent, or null when it can. One rule for both pages, the send API and the pay page. */
export function paymentLinkBlock(input: SendCheck): "replaced" | "status" | "paid" | null {
  if (input.replaced) return "replaced";
  if (input.remainingMinor === null) return (PAYMENT_LINK_STATUSES as readonly string[]).includes(input.status) ? null : "status";
  if (!(PAYMENT_LINK_BALANCE_STATUSES as readonly string[]).includes(input.status)) return "status";
  return input.remainingMinor > 0 ? null : "paid";
}
export const canSendPaymentLink = (input: SendCheck) => paymentLinkBlock(input) === null;

/**
 * Who may send a link: an admin, or the closer who submitted the player. Not other closers, not staff. The API enforces this, the buttons only follow it.
 * `submittedBy` is the account that saved the Player Details.
 */
export const canManagePaymentLink = (viewer: { id: string; role: string }, submittedBy: string | null) => can(viewer, "registrations.all") || (can(viewer, "registrations.own") && submittedBy !== null && submittedBy === viewer.id);

export const PAYMENT_URL_MAX = 2000;
export const PAYMENT_URL_MESSAGE = "Enter a full https:// link, or leave this blank.";
/** The optional provider payment URL: blank means none, otherwise an https link without credentials. Returns the normalized URL, so what is stored is what the browser opens. */
export function validatePaymentUrl(value: unknown): { ok: true; url: string | null } | { ok: false; message: string } {
  if (value === undefined || value === null) return { ok: true, url: null };
  if (typeof value !== "string") return { ok: false, message: PAYMENT_URL_MESSAGE };
  const text = value.trim();
  if (!text) return { ok: true, url: null };
  if (text.length > PAYMENT_URL_MAX || /[\s\u0000-\u001f\u007f]/.test(text)) return { ok: false, message: PAYMENT_URL_MESSAGE };
  try {
    const url = new URL(text);
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return { ok: false, message: PAYMENT_URL_MESSAGE };
    return { ok: true, url: url.href };
  } catch { return { ok: false, message: PAYMENT_URL_MESSAGE }; }
}

/** What the sender sees about a submission's latest link. `unsent` is a link that exists but was not emailed (a local run). */
export type PaymentLinkState = "sent" | "unsent" | "send_failed" | "used" | "expired" | "revoked";
export const PAYMENT_LINK_STATE_LABEL: Record<PaymentLinkState, string> = {
  sent: "Sent", unsent: "Not emailed", send_failed: "Email failed", used: "Receipt uploaded", expired: "Expired", revoked: "Replaced or revoked",
};

export type PaymentLinkRow = { sent_at: string | null; send_error: string | null; used_at: string | null; revoked_at: string | null; expires_at: string };
/** `now` is epoch milliseconds. Used wins over revoked, which wins over expired, which wins over the sending outcome. */
export function paymentLinkState(row: PaymentLinkRow, now: number): PaymentLinkState {
  if (row.used_at) return "used";
  if (row.revoked_at) return "revoked";
  if (Date.parse(row.expires_at) <= now) return "expired";
  if (row.send_error === "send_failed") return "send_failed";
  if (row.sent_at) return "sent";
  return "unsent";
}
/** True while a link can still be used for an upload. */
export const paymentLinkUsable = (row: PaymentLinkRow, now: number) => ["sent", "unsent", "send_failed"].includes(paymentLinkState(row, now));

/** What the sender's page shows about the latest link. Never the token or its hash. */
export type PaymentLinkSummary = { state: PaymentLinkState; sentAt: string | null; expiresAt: string; usedAt: string | null; paymentUrl: string | null };
export type PaymentLinkInfo = {
  /** True when this viewer may send or resend: an admin or the submitting closer, while something is left to pay (or, with no ledger price, the status still waits for a receipt). */
  canSend: boolean;
  /** The newest link, whatever its state, or null when none was ever made. */
  latest: PaymentLinkSummary | null;
};

export type PayFigures = { currency: string; priceMinor: number; paidMinor: number; remainingMinor: number };
export type PayReceipt = { title: string; details: { label: string; value: string; figure?: boolean }[]; total?: { label: string; value: string } };

export type PayProfile = { name: string; email: string; whatsapp: string };
/** The player's own three values for the band on the pay page (plan 0080): nothing else from the answers, so no internal note, closer or review detail can reach this public page. */
export function payProfile(stored: Partial<OnboardingAnswers>): PayProfile {
  const answers = withDefaults(stored);
  return { name: `${answers.firstName} ${answers.lastName}`.trim(), email: answers.playerEmail, whatsapp: whatsappNumber(answers) || answers.whatsappNational };
}

/** The pay page's receipt: the program and the money, from the ledger. With no ledger price it has the typed lines that exist and no closing total. */
export function payReceipt(stored: Partial<OnboardingAnswers>, figures?: PayFigures | null): PayReceipt {
  const answers = withDefaults(stored), money = (value: string) => formatMoney(value, answers.currency) ?? "", ledger = (minor: number) => formatMinor(minor, figures?.currency ?? "");
  const details = [
    { label: "Program", value: answers.program }, { label: "Payment plan", value: paymentPlanLabel(answers.paymentPlan) },
    { label: "Total program price", value: figures ? ledger(figures.priceMinor) : money(answers.totalPrice), figure: true }, { label: "Amount paid so far", value: figures ? ledger(figures.paidMinor) : money(answers.amountPaid), figure: true },
  ].filter(line => line.value.trim() !== "");
  return { title: "Program and payment", details, ...(figures ? { total: { label: "Remaining balance", value: ledger(figures.remainingMinor) } } : {}) };
}

export const PAYMENT_LINK_SUBJECT = "Your secure FUTXPERFORM payment page";
export const PAYMENT_LINK_BUTTON = "Open your payment page";
/**
 * How long the payer's link works, as the email says it (issue #595, R3 5.3): until the held date, 23:59 in the player's city time, or a number of days when no date is held.
 * `heldUntil` is DD/MM/YYYY, `city` the city of the player's zone (`zoneCity`), never the raw zone.
 */
export type PaymentLinkLife = { heldUntil: string; city: string } | { days: number };
/**
 * The email with the link (issue #337, design 09; R3 5.3). Plain and short: what the page is for, the details to pay (the rows that exist: the player, the amount, the reference, the
 * date to pay before), the link, how long it works, and who to email for a new one. No other detail. The text part has the same sentences and the link after the button label.
 */
export function paymentLinkMail(input: { to: string; firstName: string; link: string; playerName?: string; amount?: string; reference?: string; life?: PaymentLinkLife }): Mail {
  const first = bodyLine(input.firstName).split(" ")[0] ?? "", life = input.life ?? { days: R3_DEFAULTS.link_no_held_date_days };
  const works = "heldUntil" in life ? `until ${life.heldUntil}, 23:59 ${copyTimeWords(first, bodyLine(life.city))}` : `for ${life.days} days`;
  const expiry = `This link works ${works} and stops working once the receipt is uploaded. If it has expired, email ${EMAIL_SUPPORT_ADDRESS} for a new one. We never ask for passwords or card details by email.`;
  const rows: EmailRow[] = [...(input.playerName ? [["Player", bodyLine(input.playerName)] as EmailRow] : []), ...(input.amount ? [["Amount", input.amount] as EmailRow] : []),
    ...(input.reference ? [["Reference", input.reference] as EmailRow] : []), ...("heldUntil" in life ? [["Pay before", life.heldUntil, true] as EmailRow] : [])];
  return { to: input.to, subject: PAYMENT_LINK_SUBJECT, ...renderEmail({
    preheader: "Pay and upload your receipt.", logoUrl: emailLogoUrl(input.link), label: "Payment", headline: "Your payment page is ready.",
    blocks: [emailParagraph("Check the details, make the payment and upload the receipt on this secure page."), emailButton(input.link, PAYMENT_LINK_BUTTON), emailNote(expiry), ...(rows.length ? [emailRows(rows)] : [])],
  }) };
}
