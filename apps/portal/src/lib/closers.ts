import type { ApprovalStatus } from "./player-approvals";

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
  return [currency, number.toLocaleString("en", { minimumFractionDigits: number % 1 ? 2 : 0, maximumFractionDigits: 2 })].filter(Boolean).join(" ");
}

/** Outstanding payments: an approved sale that still has a balance above zero. */
export const isOutstanding = (status: ApprovalStatus, money: Pick<Money, "totalPrice" | "amountPaid">) => status === "approved" && (remainingBalance(money) ?? 0) > 0;

/** Registration status as the Construction doc names it, with the review state the portal has (a waiting submission reads "Pending Approval", plan 0039). */
export const REGISTRATION_LABEL: Record<ApprovalStatus, string> = { pending_review: "Pending Approval", approved: "Approved", changes_requested: "Changes requested", rejected: "Rejected" };

/** One row of the dashboard. */
export type CloserPlayerRow = {
  id: string; playerName: string; playerEmail: string; program: string; status: ApprovalStatus; submittedAt: string;
  currency: string; totalPrice: string; amountPaid: string;
  /** Remaining balance in the major unit, or null when the price or the amount paid is not given. */
  remaining: number | null;
  /** The closer who submitted it. Shown to admins only. */
  closerName: string;
};

export type CloserListing = {
  rows: CloserPlayerRow[]; total: number; page: number; pageSize: number;
  counts: Record<CloserTab, number>;
  /** Admins only: the closers (and admins) who have submitted, for the Closer filter. */
  closers: { id: string; name: string }[];
  isAdmin: boolean;
};

/** One submission for the player view. Receipts are not included: they stay admin-only (plan 0026). */
export type CloserPlayerDetail = {
  id: string; status: ApprovalStatus; submittedAt: string; decidedAt: string | null;
  /** The approver's reason when changes were requested or the submission was rejected. */
  decisionReason: string | null;
  closerName: string; canResubmit: boolean;
  groups: { title: string; rows: { label: string; value: string }[] }[];
  remaining: number | null; currency: string;
};
