import { withSign } from "./payment-plan";
import { longDay } from "./dates";
import type { CvActor, CvStoredStatus } from "./cv";
import type { VideoStatus } from "./video";
import type { IconName, StatusTone } from "@fxp/design-system";
import type { PaymentLinkInfo } from "./payment-link";
import type { RegistrationStatus } from "./player-approvals";

/**
 * Closer Dashboard (plan 0031): the tabs, the row the dashboard shows and the balance rule. Pure, shared by the API and the pages.
 * Only what the stored submissions hold is shown. Installments, verified payments and invoices are not tracked yet, so those columns say so.
 */

export const CLOSER_TABS = [
  { value: "all", label: "All Players" },
  { value: "pending", label: "Pending Approvals" },
  { value: "approved", label: "Approved Players" },
  { value: "outstanding", label: "Outstanding Payments" },
] as const;
export type CloserTab = typeof CLOSER_TABS[number]["value"];
export const CLOSER_TAB_VALUES = CLOSER_TABS.map(tab => tab.value) as [CloserTab, ...CloserTab[]];

/** The starting tab of My Players from its `?tab=` address (plan 0050): a known tab, else All. Anything else, such as an array or a stray word, is ignored. */
export const startingTab = (value: unknown): CloserTab => CLOSER_TAB_VALUES.find(tab => tab === value) ?? "all";

/** The money columns of one submission. Amounts are decimal strings as the form stored them ("1200" or "1200.50"), blank when not given. */
export type Money = { currency: string; totalPrice: string; amountPaid: string };

const cents = (value: string) => Math.round(Number(value.replace(/[,\s]/g, "")) * 100);
const valid = (value: string) => /\S/.test(value) && Number.isFinite(cents(value));

/**
 * What is still owed: total price minus amount paid. Undefined unless both are given. Never below zero (an overpayment shows as 0).
 * The server passes the live ledger price as `totalPrice` while the ledger holds one (an admin's price edit, plan 0049), else the price as typed.
 */
export function remainingBalance(money: Pick<Money, "totalPrice" | "amountPaid">): number | undefined {
  if (!valid(money.totalPrice) || !valid(money.amountPaid)) return undefined;
  return Math.max(0, cents(money.totalPrice) - cents(money.amountPaid)) / 100;
}

/** An amount with its currency code, or undefined when the amount is not given. */
export function formatMoney(amount: string | number | undefined, currency: string): string | undefined {
  if (amount === undefined || amount === "") return undefined;
  const number = typeof amount === "number" ? amount : cents(amount) / 100;
  if (!Number.isFinite(number)) return undefined;
  // Every money value shows its currency symbol (€2,500, £1,063); without a currency, the plain number.
  return currency ? withSign(number, currency) : number.toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Outstanding payments: an approved sale that still has a balance above zero. */
export const isOutstanding = (status: RegistrationStatus, money: Pick<Money, "totalPrice" | "amountPaid">) => (status === "approved" || status === "funds_received") && (remainingBalance(money) ?? 0) > 0;

/** Registration status as the Construction doc names it, with the review state the portal has (a waiting submission reads "Pending Approval", plan 0039). */
export const REGISTRATION_LABEL: Record<RegistrationStatus, string> = {
  awaiting_payment: "Awaiting payment", pending_review: "Pending Approval", approved: "Approved", changes_requested: "Changes requested", rejected: "On hold",
  // The new payment flow (plan 0108), with the staff labels of the payment plan review.
  proof_uploaded: "Proof uploaded", card_requested: "Card requested", card_link_sent: "Card link sent", funds_received: "Funds received",
};

/** Badge colour of each registration status, in the table and on the dashboard. */
export const REGISTRATION_TONE: Record<RegistrationStatus, StatusTone> = {
  awaiting_payment: "neutral", pending_review: "warning", approved: "success", changes_requested: "info", rejected: "neutral",
  proof_uploaded: "warning", card_requested: "info", card_link_sent: "info", funds_received: "success",
};

/** Date of a submission in the viewer's locale. */
export const submittedDate = (iso: string) => longDay(iso);

/** How many of the latest submissions the dashboard lists under Recent Registrations (plan 0050). */
export const RECENT_REGISTRATIONS = 5;

/** The four stat cards of the Closer Dashboard (plan 0050), from the listing's counts. The first three link to the matching tab of My Players; Needs Changes has no tab. */
export function dashboardCards(counts: CloserListing["counts"] | undefined): { title: string; value: number | string; caption: string; icon: IconName; href?: string }[] {
  const value = (count: number | undefined) => count ?? "—";
  return [
    { title: "Registrations", value: value(counts?.all), caption: "Submitted players", icon: "players", href: "/closers/players?tab=all" },
    { title: "Pending Approval", value: value(counts?.pending), caption: "Awaiting admin", icon: "clock", href: "/closers/players?tab=pending" },
    { title: "Approved", value: value(counts?.approved), caption: "Approved registrations", icon: "check-circle", href: "/closers/players?tab=approved" },
    { title: "Needs Changes", value: value(counts?.changesRequested), caption: "Require corrections", icon: "warning" },
  ];
}

/** One row of the dashboard. */
export type CloserPlayerRow = {
  id: string; playerName: string; playerEmail: string; program: string; status: RegistrationStatus; submittedAt: string;
  currency: string; totalPrice: string; amountPaid: string;
  /** Remaining balance in the major unit, or null when the price or the amount paid is not given. */
  remaining: number | null;
  /** The closer who submitted it. Shown to admins only. */
  closerName: string;
};

export type CloserListing = {
  rows: CloserPlayerRow[]; total: number; page: number; pageSize: number;
  /** One count per tab, plus the submissions sent back for changes (the dashboard's Needs Changes card; they are also counted under `pending`). */
  counts: Record<CloserTab, number> & { changesRequested: number };
  /** Admins only: the closers (and admins) who have submitted, for the Closer filter. */
  closers: { id: string; name: string }[];
  isAdmin: boolean;
};

/** One submission for the player view. Receipts are not included: they stay admin-only (plan 0026). */
export type CloserPlayerDetail = {
  id: string; status: RegistrationStatus; submittedAt: string; decidedAt: string | null;
  /** The approver's reason when changes were requested or the submission was rejected. */
  decisionReason: string | null;
  closerName: string; canResubmit: boolean;
  groups: { title: string; rows: { label: string; value: string }[] }[];
  remaining: number | null; currency: string;
  /** Issue #718: a new-flow registration's money from its payment plan (minor units, in `currency`); the page shows it instead of the old ledger's Payments card. Null for an old registration. */
  plan: { priceMinor: number; verifiedMinor: number; remainingMinor: number } | null;
  /** The payment link (plan 0067): whether this viewer may send or resend it, and the latest link's state. */
  paymentLink: PaymentLinkInfo;
  /** The player's CV and newest video statuses (null without a GHL contact), for the player progress stepper. */
  cvStatus: CvStoredStatus | null; /** Issue #654: in For Revision, who asked for the change. */ cvRevisionBy?: CvActor; videoStatus: VideoStatus | null;
};
