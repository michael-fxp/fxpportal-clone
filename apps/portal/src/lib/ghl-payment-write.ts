import { customValue } from "./players";
import type { FieldDefs, GhlContact } from "./players";
import { parseEuroMinor } from "./ghl-balance";

/**
 * Issue #506 (epic #500, owner decision 3 of 9 Dec 2026): the GHL contact fields a settled, matched Airwallex deposit writes, and nothing else. Pure and client-safe.
 * - "FXP Last Payment Amount" and "FXP Last Payment Date": the deposit's EUR amount and the day it settled.
 * - "FXP Payment Type": how it was paid ("Bank Transfer": an Airwallex deposit is always a bank transfer).
 * - "Total Amount Paid": the contact's value before the write plus the amount (the field #501 reads as paid so far).
 * - "FXP Next Due Date": the plan's next due date after this payment; left out when nothing more is due (the #501 balance ignores it once nothing is owing).
 * - "FXP Payment Note": which instalment, for example "Instalment 2 of 3" ("Full payment" for a plan paid in one payment). There is no instalment field in GHL.
 * The labels and the field matching are #501's (`FIELD_LABELS` in lib/players.ts), never a second mapping.
 */
export const GHL_PAYMENT_FIELDS = ["lastPaymentAmount", "lastPaymentDate", "paymentType", "amountPaid", "nextDueDate", "paymentNote"] as const;
export type GhlPaymentField = typeof GHL_PAYMENT_FIELDS[number];

/** What the portal knows about the payment when it is recorded (D1 only, no GHL read). `paidOn` and `nextDueOn` are YYYY-MM-DD. */
export type GhlPaymentFacts = { seq: number; of: number; amountMinor: number; paidOn: string; method: "bank_transfer"; nextDueOn: string | null };
/** Issue #908: a write of "FXP Next Due Date" alone, for a payment whose own write went out before the portal knew the date. It adds no money, so it may be sent again. */
export type GhlDueDateFacts = { dueDateOnly: true; seq: number; of: number; nextDueOn: string };
/** One custom field value in GHL's write shape. */
export type GhlFieldValue = { id: string; field_value: string };

export const PAYMENT_TYPE_TEXT: Record<GhlPaymentFacts["method"], string> = { bank_transfer: "Bank Transfer" };
/** The payment note: "Instalment 2 of 3", or "Full payment" when the plan is paid in one payment. */
export const paymentNote = (seq: number, of: number) => (of <= 1 ? "Full payment" : `Instalment ${seq} of ${Math.max(seq, of)}`);
/** A EUR amount as GHL's money fields take it: units with two decimals, no symbol ("1250.00"). */
export const moneyValue = (minor: number) => (minor / 100).toFixed(2);

export type ResolvedPayment = { ok: true; fields: GhlFieldValue[]; paidMinor: number } | { ok: false; error: "field_missing" | "field_ambiguous" | "paid_unreadable"; missing?: GhlPaymentField[] };

/**
 * The values to write for one payment on this contact. Refused (nothing written) when a field is missing in the location, when two of them match the same GHL field, or
 * when "Total Amount Paid" holds a value that is not an amount (it is never overwritten with a guess). An empty "Total Amount Paid" counts as 0.
 */
export function ghlPaymentFields(defs: FieldDefs, contact: GhlContact, facts: GhlPaymentFacts): ResolvedPayment {
  const wanted = GHL_PAYMENT_FIELDS.filter(key => key !== "nextDueDate" || !!facts.nextDueOn);
  const missing = wanted.filter(key => !defs[key]?.[0]);
  if (missing.length) return { ok: false, error: "field_missing", missing };
  const ids = wanted.map(key => defs[key][0]!.id);
  if (new Set(ids).size !== ids.length) return { ok: false, error: "field_ambiguous" };
  const previous = parseEuroMinor(customValue(contact, [defs.amountPaid[0]!]));
  if (previous === "invalid") return { ok: false, error: "paid_unreadable" };
  const paidMinor = (previous ?? 0) + facts.amountMinor;
  const values: Record<GhlPaymentField, string> = {
    lastPaymentAmount: moneyValue(facts.amountMinor), lastPaymentDate: facts.paidOn, paymentType: PAYMENT_TYPE_TEXT[facts.method], amountPaid: moneyValue(paidMinor),
    nextDueDate: facts.nextDueOn ?? "", paymentNote: paymentNote(facts.seq, facts.of),
  };
  return { ok: true, paidMinor, fields: wanted.map((key, index) => ({ id: ids[index]!, field_value: values[key] })) };
}

/** Issue #908: the one field of a due-date write. */
export const ghlDueDateField = (defs: FieldDefs, facts: GhlDueDateFacts): { ok: true; fields: GhlFieldValue[] } | { ok: false; error: "field_missing"; missing: GhlPaymentField[] } =>
  defs.nextDueDate?.[0] ? { ok: true, fields: [{ id: defs.nextDueDate[0].id, field_value: facts.nextDueOn }] } : { ok: false, error: "field_missing", missing: ["nextDueDate"] };

/**
 * Issue #506 (QA of b4f0dbee): whether GHL's last payment is this one. A "Total Amount Paid" equal to a write's target proves nothing alone: another payment of the same
 * amount gives the same total. "FXP Payment Note" names the instalment ("Instalment 1 of 2") and "FXP Last Payment Amount" the amount; both must be this payment's.
 * The date is not compared: GHL may return a date field in another format, and the note already tells two instalments of one plan apart.
 * `note`: the note GHL holds (for the text when it is another payment).
 */
export function lastPaymentOf(defs: FieldDefs, contact: GhlContact, facts: GhlPaymentFacts): { same: boolean; note: string } {
  const note = defs.paymentNote?.[0] ? String(customValue(contact, [defs.paymentNote[0]]) ?? "").trim() : "";
  const amount = defs.lastPaymentAmount?.[0] ? parseEuroMinor(customValue(contact, [defs.lastPaymentAmount[0]])) : null;
  return { same: note === paymentNote(facts.seq, facts.of) && amount === facts.amountMinor, note };
}

/** What Mark resolved by hand does, shown before it acts (the plan page asks for confirmation; the action needs `confirmed: true`). The title and the body of that question. */
export const RESOLVE_GHL_CONFIRM = { title: "GHL was set by hand; this closes the update for good.", body: "The portal will not send this payment to GHL again, and Retry is no longer offered. Continue?" } as const;
