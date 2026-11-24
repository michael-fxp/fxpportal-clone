/**
 * Issue #175: offers in other currencies, converted from the EUR Price Book price at the Airwallex rate locked on the offer.
 *
 * The lock (`payment_plans.fx_rates_json`, issue #180's shape) keeps two maps per currency: `rates` is 1 unit of the currency in EUR (for example 0.92 for USD, as Airwallex
 * quotes it, at most 10 decimals) and `perEur` is units per 1 EUR at 6 decimals, rounded UP from the Airwallex figure. The quotes and the conversion back both use `perEur`
 * (payment-plan `quoteMinor`, `toEurMinor`), so they always agree. All sums are exact (BigInt, no floats).
 * - A quote (what the player transfers) is EUR × perEur, rounded UP to the nearest 5 whole units: €1,600 at 0.92 (1.086957 per EUR) is $1,740. EUR stays the exact price.
 * - A transfer received in a currency is converted back to EUR cents at the same perEur, rounded down. Because the quote rounds up, an exact quoted payment always covers
 *   the EUR price.
 */

/** The currencies FXP can receive (brief 6.2), in the order the payment screen lists them. Anything else pays EUR. */
export const RECEIVABLE_CURRENCIES = ["EUR", "GBP", "USD", "CAD", "AUD", "NZD", "SGD", "AED", "ILS", "MXN"] as const;
export type ReceivableCurrency = typeof RECEIVABLE_CURRENCIES[number];
export const FOREIGN_CURRENCIES = RECEIVABLE_CURRENCIES.filter(currency => currency !== "EUR") as Exclude<ReceivableCurrency, "EUR">[];
export const isReceivable = (value: string): value is ReceivableCurrency => (RECEIVABLE_CURRENCIES as readonly string[]).includes(value);

/**
 * The rates locked on an offer (`payment_plans.fx_rates_json`), taken when the offer is made or reopened. `rates` is 1 unit of the currency in EUR; `perEur` is units per
 * 1 EUR (at most 6 decimals), which the quotes and the conversion back use. `source`: "airwallex", "test" (fake rates outside production) or "settings" (issue #180's admin rates).
 */
export type LockedRates = { rates: Partial<Record<string, string>>; perEur: Partial<Record<string, string>>; takenAt: string; source: string };

const SCALE_DIGITS = 10, SCALE = 10n ** BigInt(SCALE_DIGITS), MICRO = 1_000_000n;
const RATE = /^\d{1,6}(\.\d{1,20})?$/;
/** A positive decimal rate string. */
export const rateValid = (value: string) => RATE.test(value) && scaled(value) > 0n;
/** The rate in units of 10^-10 (extra decimals are dropped). */
function scaled(rate: string): bigint {
  const [whole, fraction = ""] = rate.split(".");
  return BigInt(whole) * SCALE + BigInt(fraction.padEnd(SCALE_DIGITS, "0").slice(0, SCALE_DIGITS) || "0");
}
const decimal = (value: bigint, scale: bigint, digits: number) => {
  const fraction = (value % scale).toString().padStart(digits, "0").replace(/0+$/, "");
  return fraction ? `${value / scale}.${fraction}` : `${value / scale}`;
};
/** The stored form of a rate: at most 10 decimals, trailing zeros removed. */
export const normaliseRate = (rate: string): string => decimal(scaled(rate), SCALE, SCALE_DIGITS);
/** 1 ÷ rate, rounded down to 10 decimals (units per 1 EUR to EUR per unit, or back). */
export function invertRate(rate: string): string {
  const value = scaled(rate);
  if (value <= 0n) throw new Error("rate must be positive");
  return decimal((SCALE * SCALE) / value, SCALE, SCALE_DIGITS);
}
/** A rate rounded UP to 6 decimals (units per 1 EUR, so a quote is never too low). */
export function ceilPerEur(rate: string): string {
  const value = scaled(rate), step = SCALE / MICRO;
  return decimal((value + step - 1n) / step, MICRO, 6);
}
/** Units per 1 EUR from 1 unit in EUR: 1 ÷ rate, rounded UP to 6 decimals. */
export function perEurOf(eurPerUnit: string): string {
  const value = scaled(eurPerUnit);
  if (value <= 0n) throw new Error("rate must be positive");
  return decimal((MICRO * SCALE + value - 1n) / value, MICRO, 6);
}
/** The lock for rates given as 1 unit in EUR (the fake rates and tests). */
export const lockFromEurRates = (rates: Partial<Record<string, string>>, takenAt: string, source: string): LockedRates => {
  const entries = Object.entries(rates).filter((entry): entry is [string, string] => typeof entry[1] === "string" && rateValid(entry[1]));
  return { rates: Object.fromEntries(entries.map(([currency, rate]) => [currency, normaliseRate(rate)])), perEur: Object.fromEntries(entries.map(([currency, rate]) => [currency, perEurOf(rate)])), takenAt, source };
};

/** The amount to transfer in the currency, in WHOLE units: EUR cents × perEur ÷ 100, rounded up to the next multiple of 5. */
export function quoteUnits(eurMinor: number, perEur: string): number {
  const step = SCALE * 100n * 5n;
  return Number(((BigInt(eurMinor) * scaled(perEur) + step - 1n) / step) * 5n);
}
