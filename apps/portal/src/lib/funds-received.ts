import type { ConfirmOptions } from "@fxp/design-system";
import type { PlanReview } from "@/server/payment-flow";
import { moneyMinor } from "./payment-plan";

/**
 * Issues #692 and #693: the model behind the one Funds Received button on /approvals/<id>. Pure: no React, no clock. `prefill` is what the record form starts from; `fundsPlan` is what one
 * press of the button will do (record, then tick if the total covers what is due; or tick only, after a record whose tick failed) and the question it asks first.
 */

/** What the record form holds. Amounts are plain decimal strings ("2500.00"), as the money field keeps them. */
export type RecordForm = { method: string; receivedIn: string; amount: string; currency: string; receivedOn: string };
type Quoted = Pick<PlanReview, "quotes" | "payments" | "paymentCurrency">;

/** The decimal string a money field holds for an amount in minor units: 250000 gives "2500.00". */
export const fieldAmount = (minor: number) => (minor / 100).toFixed(2);

/** The currency of the proof that waits for the first payment (what the player ticked they sent), else the plan's payment currency (issue #176). */
export const declaredCurrency = (review: Pick<PlanReview, "payments" | "paymentCurrency">, seq = 1) =>
  review.payments.find(payment => payment.seq === seq && payment.uploadedAt && !payment.rejectedAt && !payment.recordedAt)?.declaredCurrency ?? review.paymentCurrency;

/** Issue #180: the locked quote of what is due now for payment `seq`, in `code`. */
export const quoteOf = (review: Pick<PlanReview, "quotes">, seq: 1 | 2, code: string) => review.quotes.find(quote => quote.seq === seq && quote.currency === code);
/** The currencies a payment can be recorded in: the ones the offer has a quote for. */
export const currencies = (review: Pick<PlanReview, "quotes">, seq: 1 | 2) => review.quotes.filter(quote => quote.seq === seq).map(quote => quote.currency);
/** Issue #180: how far below the locked quote the amount typed is, in its currency, or null (nothing typed, or not below). Staff can still record it. */
export function shortfall(review: Pick<PlanReview, "quotes">, seq: 1 | 2, code: string, typed: string): string | null {
  const quote = quoteOf(review, seq, code), minor = Math.round(Number(typed) * 100);
  return quote && typed && Number.isFinite(minor) && minor > 0 && minor < quote.amountMinor ? moneyMinor(quote.amountMinor - minor, code) : null;
}
/** Issue #344: the amount typed (in EUR at the locked quote's ratio for another currency) is within the tolerance of what is still due, but not exact: recording it accepts it. */
export function withinTolerance(review: Pick<PlanReview, "quotes" | "remaining">, seq: 1 | 2, code: string, typed: string): boolean {
  const remaining = review.remaining.find(item => item.seq === seq), left = remaining?.eurMinor, quote = quoteOf(review, seq, code), minor = Math.round(Number(typed) * 100);
  if (!quote || !left || !typed || !Number.isFinite(minor) || minor <= 0 || quote.amountMinor <= 0) return false;
  const eur = code === "EUR" ? minor : Math.round(minor * left / quote.amountMinor);
  return eur !== left && Math.abs(eur - left) <= (remaining?.toleranceMinor ?? 0);
}

/** Issue #692 decision 1: the locked quote of what is due now in `currency`, as a field value; empty when the offer has no quote in it. */
export function quoteAmount(review: Pick<PlanReview, "quotes">, currency: string): string {
  const quote = quoteOf(review, 1, currency);
  return quote && quote.amountMinor > 0 ? fieldAmount(quote.amountMinor) : "";
}

/**
 * Issue #692: the amount received starts as the locked quote due now, in the currency of the proof (the full price of a Full plan, the deposit or first part of a Deposit or Split plan,
 * what is still due after a short payment), and the date received as today in the business time zone (`today`, YYYY-MM-DD). Staff can change both.
 */
export function prefill(review: Quoted, today: string): Pick<RecordForm, "currency" | "amount" | "receivedOn"> {
  const currency = declaredCurrency(review);
  return { currency, amount: quoteAmount(review, currency), receivedOn: today };
}

/** Why the tick waits when the press only records. */
export type FundsWait = "short" | "revolut";
/**
 * What one press does. `tick`: every part is recorded and covers what is due, so only Funds Received is left. `record`: the amount typed is recorded, then Funds Received follows when the total
 * covers what is due (`ends: "funds"`), or the press stops at the record (`ends: "record"`, with the reason in `waits`). `accept`: within the tolerance but not exact ("Accept as paid in full").
 * `confirm` is the question the page asks before it sends anything; `done` the notice when the press ends as planned.
 */
export type FundsPlan = { mode: "tick" | "record"; ends: "funds" | "record"; accept: boolean; waits: FundsWait | null; confirm: ConfirmOptions; done: string };

type PlanFacts = Pick<PlanReview, "quotes" | "remaining" | "tolerance" | "canFundsReceived" | "acceptAsPaid" | "revolutPending" | "amountStillDue">;
const COMES_IN = "The player gets You're in and the Welcome Pack.";
/** The notices of a press that recorded the payment and ticked Funds Received. */
export const RECORDED_AND_TICKED = "Payment recorded and Funds Received ticked. The player is in.";
export const RECORDED_AND_ACCEPTED = "Payment recorded and accepted as paid in full. Funds Received: the player is in.";

export function fundsPlan(review: PlanFacts, form: Pick<RecordForm, "method" | "receivedIn" | "amount" | "currency">): FundsPlan {
  if (review.canFundsReceived) {
    const accept = review.acceptAsPaid;
    return {
      mode: "tick", ends: "funds", accept, waits: null,
      confirm: accept
        ? { title: "Accept as paid in full and tick Funds Received?", body: `The payment is ${review.amountStillDue ? `${review.amountStillDue} short` : "a little over"}, within the ${review.tolerance} tolerance. The difference is logged as FX variance. ${COMES_IN}`, confirmLabel: "Accept as paid in full" }
        : { title: "Tick Funds Received?", body: COMES_IN, confirmLabel: "Funds Received" },
      done: accept ? "Accepted as paid in full. Funds Received: the player is in." : "Funds Received. The player is in.",
    };
  }
  const code = form.method === "card" ? "EUR" : form.currency;
  const minor = Math.round(Number(form.amount) * 100), money = Number.isFinite(minor) && minor > 0 ? moneyMinor(minor, code) : "the payment";
  const left = review.remaining.find(item => item.seq === 1), quote = review.quotes.find(item => item.seq === 1 && item.currency === code);
  // The euro value that counts: the amount itself in EUR, else at the ratio of the locked quote to what is due (the server works it out at the locked rate).
  const eur = code === "EUR" ? minor : left && quote && quote.amountMinor > 0 ? Math.round(minor * left.eurMinor / quote.amountMinor) : Number.NaN;
  const diff = left ? eur - left.eurMinor : Number.NaN, tolerance = left?.toleranceMinor ?? 0;
  const covers = Number.isFinite(diff) && diff >= -tolerance && minor > 0;
  const revolut = review.revolutPending === true || (form.method !== "card" && form.receivedIn === "revolut" && code !== "EUR");
  if (covers && !revolut) {
    const accept = diff !== 0 && Math.abs(diff) <= tolerance;
    return {
      mode: "record", ends: "funds", accept, waits: null,
      confirm: accept
        ? { title: `Record ${money} and accept as paid in full?`, body: `It is ${moneyMinor(Math.abs(diff), "EUR")} ${diff < 0 ? "short of" : "over"} what is due, within the ${review.tolerance} tolerance. The difference is logged as FX variance. ${COMES_IN}`, confirmLabel: "Accept as paid in full" }
        : { title: `Record ${money} and tick Funds Received?`, body: COMES_IN, confirmLabel: "Funds Received" },
      done: accept ? RECORDED_AND_ACCEPTED : RECORDED_AND_TICKED,
    };
  }
  if (revolut) return {
    mode: "record", ends: "record", accept: false, waits: "revolut",
    confirm: { title: `Record ${money} only?`, body: "Revolut money in another currency is recorded at the locked rate for now. Funds Received waits for its EUR amount: enter it on the convert task. The tolerance check runs on it.", confirmLabel: "Record payment" },
    done: "Payment recorded. Funds Received waits for the EUR amount on the convert task.",
  };
  const short = quote && minor > 0 ? moneyMinor(Math.max(quote.amountMinor - minor, 0), code) : null;
  return {
    mode: "record", ends: "record", accept: false, waits: "short",
    confirm: { title: `Record ${money} only?`, body: `${short ? `That is ${short} short of what is due, more than` : "That is short of what is due by more than"} the ${review.tolerance} tolerance, so Funds Received waits for the rest. The player and the payer are emailed the balance.`, confirmLabel: "Record payment" },
    done: "Payment recorded. Funds Received waits for the rest of the amount.",
  };
}
