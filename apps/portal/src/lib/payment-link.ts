import { can } from "./permissions";
import { formatMoney } from "./closers";
import { formatMinor } from "./payments";
import { bodyLine, emailButton, emailLayout, emailLogoUrl, emailNote, emailParagraph } from "./email-layout";
import type { Mail } from "./approval-notice";
import { paymentPlanLabel, whatsappNumber, withDefaults } from "./onboarding";
import type { OnboardingAnswers } from "./onboarding";

/**
 * The one-time payment link (plan 0067, rebuilt from the design of plan 0063). Pure: the rules the API and the pages share, the player's read-only details and the email.
 * The link is `APP_URL/pay/<token>`: 32 random bytes in hex, only their SHA-256 stored, one open link per submission, valid for 24 hours or until the player uploads
 * their receipt, whichever comes first. A used, revoked, expired or unknown token all get the same words, so the page never says whether a token ever existed.
 */

export const PAYMENT_LINK_HOURS = 24;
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

export const PAYMENT_LINK_SUBJECT = "FUTXPERFORM: upload your payment receipt";
export const PAYMENT_LINK_BUTTON = "Upload receipt";
/**
 * The email with the link (look: plan 0069). Plain and short: the link, how long it lasts, and what it is for. Only the player's first name; no amounts, no program, no other detail.
 * The text part is the same sentences in the same order, with the link after the button label.
 */
export function paymentLinkMail(input: { to: string; firstName: string; link: string }): Mail {
  const name = bodyLine(input.firstName) || "there";
  const greeting = `Hi ${name},`;
  const intro = "Your secure FUTXPERFORM page is ready. Check your details, pay and upload your payment receipt there.";
  const expiry = `The link expires in ${PAYMENT_LINK_HOURS} hours and stops working once your receipt is uploaded. If it has expired, ask the FUTXPERFORM team for a new one.`;
  const safety = "We never ask for passwords or card details by email. If you did not expect this message, you can ignore it.";
  const html = emailLayout({
    preheader: "Your secure page to upload your payment receipt.",
    logoUrl: emailLogoUrl(input.link),
    blocks: [emailParagraph(greeting), emailParagraph(intro), emailButton(input.link, PAYMENT_LINK_BUTTON), emailNote(expiry), emailNote(safety)],
  });
  const text = [greeting, intro, `${PAYMENT_LINK_BUTTON}: ${input.link}`, expiry, safety].join("\n\n");
  return { to: input.to, subject: PAYMENT_LINK_SUBJECT, html, text };
}
