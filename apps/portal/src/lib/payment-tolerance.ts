import type { R3Settings } from "./r3-settings";

/**
 * Issue #594 (R3.1 spec 4.3): the short payment tolerance. One rule for full, split and custom plan payments: 1% of the amount due, capped at 15.00 EUR or the equivalent in the
 * payment currency (both are settings, `readR3Settings`). Examples: 2,500.00 due allows 15.00, 1,000.00 allows 10.00, 500.00 allows 5.00.
 */
export type ToleranceRule = Pick<R3Settings, "short_payment_tolerance_percent" | "short_payment_tolerance_cap_minor">;
/** What `eurMinor` euro cents are in `currency` minor units, at the rate locked on the offer (the FX quote path: `quoteMinor` in `payment-plan.ts`). */
export type EurQuote = (eurMinor: number, currency: string) => number | undefined;

/**
 * The tolerance, in minor units of the currency the amount due is in (the one on the payment screen): the percent of that amount due, or the cap converted with `quote`
 * (not needed for EUR), whichever is less. The portal books every payment in euros, so it calls this with "EUR".
 */
export function toleranceMinor(amountDueMinor: number, currency: string, settings: ToleranceRule, quote?: EurQuote): number {
  const percent = Math.floor(Math.max(amountDueMinor, 0) * settings.short_payment_tolerance_percent / 100 + 1e-9);
  const cap = currency === "EUR" ? settings.short_payment_tolerance_cap_minor : quote?.(settings.short_payment_tolerance_cap_minor, currency);
  if (cap === undefined) throw new Error(`A quote is needed to convert the tolerance cap to ${currency}.`);
  return Math.max(0, Math.min(percent, cap));
}

/** The tolerance on an amount due in euros. */
export const eurTolerance = (dueMinor: number, rule: ToleranceRule) => toleranceMinor(dueMinor, "EUR", rule);
/** Whether `receivedMinor` counts as paying `dueMinor` in full (euros): not nothing, and short by no more than the tolerance. */
export const toleranceAccepts = (receivedMinor: number, dueMinor: number, rule: ToleranceRule) => receivedMinor > 0 && receivedMinor >= dueMinor - eurTolerance(dueMinor, rule);
