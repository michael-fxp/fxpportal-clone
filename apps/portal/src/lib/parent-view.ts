import { playerDate } from "./dates";
import { investmentState, invoiceLabel } from "./membership";
import { euro } from "./payment-plan";
import type { PlanStatus } from "./payment-plan";
import { STAGE_TOTAL, stageMeta, stageName } from "./player-stage";
import type { PlayerStage, StageNumber } from "./player-stage";
import type { Readiness, ReadinessRowId, ReadinessState } from "./readiness";

/**
 * Issue #270: what a parent or guardian reads about each linked child at /parent. Pure: the server (server/parent-view.ts) reads the facts for the parent's linked children only.
 * Read only and limited to the list the owner set: the payments and their status (with the overdue state of #264), the Window ready score (#227) before the profile is live, the
 * status stage (#229) once it is live, and the documents (the Acceptance Letter and the child's own issued invoices). Never club feedback, messages, opportunity requests, CV
 * answers, staff notes or staff contact details.
 */
export const PARENT_COPY = {
  title: "Your child's progress",
  readOnly: "This page is read only.",
  /** Issue #502 (PR B): the line while the parent can pay on a linked child's unpaid plan here (`parentOpenLine` adds the Terms and the date when those are open too). */
  payOpen: "You can pay for your child's place below. Everything else on this page is read only.",
  /** QA F1: the line while only the Terms are open to the parent (a payment matched before any proof). */
  termsOpen: "You can agree to the Terms of Service for your child below. Everything else on this page is read only.",
  termsTitle: "Terms of Service",
  termsLine: "Your child's payment is in. Agree to the Terms of Service for your child to finish the agreement.",
  noChild: "No player is linked to your login yet. Contact the FUTXPERFORM team.",
  payments: "Payments",
  noPlan: "The payment plan shows here once the team has set it up.",
  progress: "Window ready",
  progressLine: "The profile goes live for clubs at 100.",
  noProgress: "The progress score starts once the first payment is confirmed and the invoice details are in.",
  status: "Status",
  documents: "Documents",
  letter: "Acceptance Letter",
  letterLine: "The offer and the program, as a PDF",
  noInvoice: "Invoices show here once they are issued.",
  /** Issue #285: the empty line while ZOHO_BOOKS_ENABLED is off (no invoice is issued in the portal). */
  noInvoiceOff: "FXP will send the invoices.",
  support: "Questions about payments or progress? Contact the FUTXPERFORM team.",
  signOut: "Sign out",
} as const;

/** The parent's words for each payment status before the funds are received (third person: the parent is not the payer of record). */
export const PARENT_PAYMENT_TEXT: Record<Exclude<PlanStatus, "funds_received">, string> = {
  awaiting_payment: "Waiting for the first payment",
  proof_uploaded: "Payment sent, the team is checking it",
  card_requested: "Card payment requested",
  card_link_sent: "Card payment link sent",
};

/** The readiness rows in the parent's words (the player's say "Your CV"). */
export const PARENT_ROW_TITLE: Record<ReadinessRowId, string> = { payment: "Agreement and payment", details: "Player details", cv: "CV", video: "Highlights video" };
export const PARENT_ROW_NOTE: Partial<Record<ReadinessState, string>> = { team: "With the team", todo: "Your child's turn", locked: "Opens after the payment" };

export const isPendingStatus = (status: string): status is Exclude<PlanStatus, "funds_received"> => (Object.keys(PARENT_PAYMENT_TEXT) as string[]).includes(status);
export const ON_HOLD_TEXT = "On hold";

export type ParentPaymentFacts =
  | { kind: "none" }
  | { kind: "on_hold" }
  | { kind: "pending"; status: Exclude<PlanStatus, "funds_received"> }
  | { kind: "paid"; split: boolean; parts: number; paidParts: number; next: { amountMinor: number; dueOn: string | null } | null;
    /** The instalment now payable is overdue (#264: from the day after its due date until it is recorded in full). */ overdue: { title: string; amountMinor: number; dueOn: string } | null };

export type ParentPayment = { label: string; detail: string | null; overdue: string | null; tone: "success" | "warning" | "danger" | "neutral" } | null;

export function parentPayment(facts: ParentPaymentFacts): ParentPayment {
  if (facts.kind === "none") return null;
  if (facts.kind === "on_hold") return { label: ON_HOLD_TEXT, detail: null, overdue: null, tone: "neutral" };
  if (facts.kind === "pending") return { label: PARENT_PAYMENT_TEXT[facts.status], detail: null, overdue: null, tone: facts.status === "proof_uploaded" ? "neutral" : "warning" };
  const state = investmentState(facts);
  const overdue = facts.overdue ? `${facts.overdue.title} of ${euro(facts.overdue.amountMinor)} was due on ${playerDate(facts.overdue.dueOn)}. It is overdue.` : null;
  return { label: state.label, detail: overdue ? null : state.next, overdue, tone: overdue ? "danger" : state.next ? "neutral" : "success" };
}

export type ParentReadiness = { score: number; rows: { key: ReadinessRowId; label: string; points: number; state: ReadinessState; note?: string }[] };
export function parentReadiness(readiness: Readiness | null): ParentReadiness | null {
  if (!readiness) return null;
  return {
    score: readiness.score,
    rows: readiness.rows.map(row => ({ key: row.id, label: PARENT_ROW_TITLE[row.id], points: row.points, state: row.state, ...(PARENT_ROW_NOTE[row.state] ? { note: PARENT_ROW_NOTE[row.state] } : {}) })),
  };
}

export type ParentStage = { stage: StageNumber; total: number; title: string; meta: string };
export const parentStage = (stage: PlayerStage, zone: string, nowMs: number): ParentStage => ({ stage: stage.stage, total: STAGE_TOTAL, title: stageName(stage.stage), meta: stageMeta(stage, zone, nowMs) });

/** A child's id in a parent link: an account id (a UUID; seeded ids carry underscores). Anything else is answered as not found. */
export const CHILD_ID = /^[A-Za-z0-9_-]{1,128}$/;
export const parentLetterHref = (childId: string) => `/api/parent/children/${encodeURIComponent(childId)}/letter`;
export const parentInvoiceHref = (childId: string, paymentId: string) => `/api/parent/children/${encodeURIComponent(childId)}/invoices/${encodeURIComponent(paymentId)}`;

export type ParentDocuments = { letter: string | null; invoices: { paymentId: string; label: string; date: string | null; href: string }[] };
export function parentDocuments(childId: string, input: { letterStored: boolean; parts: number; invoices: readonly { paymentId: string; number: string | null; issuedAt: string | null; seq: number }[] }, zone?: string): ParentDocuments {
  return {
    letter: input.letterStored ? parentLetterHref(childId) : null,
    invoices: input.invoices.map(invoice => ({
      paymentId: invoice.paymentId, label: invoiceLabel(invoice, input.parts), date: invoice.issuedAt ? playerDate(invoice.issuedAt, zone) : null, href: parentInvoiceHref(childId, invoice.paymentId),
    })),
  };
}

/** One linked child as the parent sees it. `readiness` before the profile is live; `stage` once it is. */
export type ParentChildView = { id: string; name: string; payment: ParentPayment; readiness: ParentReadiness | null; stage: ParentStage | null; documents: ParentDocuments;
  /** Owner decision (11 Dec 2026): the done state of the Terms and the second payment date, with who did it ("Terms of Service accepted by you on 11/12/2026."). Null when neither is done. */
  agreed?: string | null;
  /** QA F1: the parent can agree to the Terms of Service here (the payment matched before any proof). */
  termsOpen?: boolean };

/** Owner decision (11 Dec 2026): what the parent can do on /parent now, over every linked child: pay (a proof, or an open card link), and with the proof accept the Terms or pick the date. */
export type ParentActions = { pay: boolean; terms: boolean; pick: boolean };
/** The line under the greeting: the actions open now, in order, or the read-only line when none is. */
export function parentOpenLine(actions: ParentActions | null): string {
  if (!actions?.pay) return actions?.terms ? PARENT_COPY.termsOpen : PARENT_COPY.readOnly;
  const extra = [actions.terms && "agree to the Terms of Service", actions.pick && "pick the date of the second payment"].filter(Boolean) as string[];
  if (!extra.length) return PARENT_COPY.payOpen;
  return `You can pay for your child's place below, and with it ${extra.join(" and ")}. Everything else on this page is read only.`;
}
/** The done state for the parent: who accepted the Terms and who picked the second payment date ("you" or "your child"), with the dates. */
export function parentAgreedLine(input: { termsAt: string | null; termsByParent: boolean; pickedOn: string | null; pickedByParent: boolean }, zone?: string): string | null {
  const parts: string[] = [];
  if (input.termsAt) parts.push(`Terms of Service accepted by ${input.termsByParent ? "you" : "your child"} on ${playerDate(input.termsAt, zone)}.`);
  if (input.pickedOn) parts.push(`Second payment date ${playerDate(input.pickedOn)}, picked by ${input.pickedByParent ? "you" : "your child"}.`);
  return parts.length ? parts.join(" ") : null;
}
