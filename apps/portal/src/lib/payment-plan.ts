import { z } from "zod";
import { phoneCountries, validatePhone } from "@fxp/design-system/phone";
import { RECEIVABLE_CURRENCIES, invertRate, quoteUnits } from "./fx";
import type { FixedQuotes, LockedRates, ReceivableCurrency } from "./fx";
import { amountOk, dateOk, emailOk, normalizeAmount } from "./onboarding";
import { emptyLetterAnswers, validateLetterSetup } from "./letter-fields";
import { MISSING_PRICE_ERROR, emptyPathwayAnswers, WINDOW2_LEVEL_LIST_ERROR, listPrices, validatePathway, windowsText } from "./pathway";
import type { Pathway, PathwayAnswers } from "./pathway";
import type { StruggleLine } from "./line-library";
import type { LetterAnswers, LetterSetup } from "./letter-fields";
import { MAX_INSTALMENTS, parseInstalments } from "./price-book";
import type { PriceRow } from "./price-book";
import { LEAD_ID, OFFER_END_TIME, PAYER_KINDS, ageOn, countryZone, currencyOk, isExpiryPreset, presetExpiryDate, vatOk, withRegionsForCountry } from "./registration";
import { keyList } from "./player-goals";
import { passportsText, strictPassports, strictPositions } from "./field-lists";
import { CARD_DECLINE_NOTE_MAX, CARD_DECLINE_REASON_VALUES } from "./card-decline";
import { defaultEurAccount } from "./sepa";
import { billingGiven, billingSchema } from "./billing";
import type { BillingDetails } from "./billing";
import type { EurAccount } from "./sepa";

/**
 * The new onboarding payment flow (issue #145, plan 0108). Pure: no database, no clock (today and the time zone are passed in), no React. Shared by the setup form, the API,
 * the payment screen, the letter and the tests, so the price, the reference, the statuses and the approved copy are decided in one place.
 * Money is an integer count of euro cents. The euro price is the binding amount (item 17).
 */

/* ---------- Statuses ---------- */

export const PLAN_STATUSES = ["awaiting_payment", "proof_uploaded", "card_requested", "card_link_sent", "funds_received"] as const;
export type PlanStatus = typeof PLAN_STATUSES[number];
/** What staff read for each stored status. The player reads `PLAYER_STATUS_TEXT` instead (item 1). */
export const PLAN_STATUS_LABEL: Record<PlanStatus, string> = {
  awaiting_payment: "Awaiting payment", proof_uploaded: "Proof uploaded", card_requested: "Card requested", card_link_sent: "Card link sent", funds_received: "Funds received",
};
export const PLAYER_STATUS_TEXT: Record<PlanStatus, string> = {
  awaiting_payment: "Complete your payment", proof_uploaded: "Payment sent, we're verifying", card_requested: "Card requested", card_link_sent: "Card link sent", funds_received: "You're in",
};
export const isPlanStatus = (value: string): value is PlanStatus => (PLAN_STATUSES as readonly string[]).includes(value);
/** The statuses in which the player can open only the payment screen (PDF status table). */
export const PAYMENT_ONLY: readonly PlanStatus[] = ["awaiting_payment", "card_requested", "card_link_sent"];
/** A new-flow registration in any of these is open: it blocks a second registration for the same email. */
export const OPEN_PLAN_STATUSES: readonly PlanStatus[] = PLAN_STATUSES;

export type PlanAction = "upload_first_proof" | "reject_first_proof" | "funds_received" | "request_card" | "approve_card" | "decline_card" | "return_to_bank";
/**
 * The status after an action, or undefined when the action is not allowed from `from`. The second payment never moves the status (item 9). Card (plan 2, item 7): a request only from
 * Awaiting payment; approve from Card requested; decline from Card requested; a return to bank transfer from Card requested, or from Card link sent once the invoice is cancelled
 * (the caller checks the invoice). Contact first keeps the status.
 */
export function nextPlanStatus(from: string, action: PlanAction): PlanStatus | undefined {
  if (action === "upload_first_proof") return from === "awaiting_payment" ? "proof_uploaded" : undefined;
  if (action === "reject_first_proof") return from === "proof_uploaded" ? "awaiting_payment" : undefined;
  if (action === "funds_received") return from === "proof_uploaded" || from === "card_link_sent" ? "funds_received" : undefined;
  if (action === "request_card") return from === "awaiting_payment" ? "card_requested" : undefined;
  if (action === "approve_card") return from === "card_requested" ? "card_link_sent" : undefined;
  if (action === "decline_card") return from === "card_requested" ? "awaiting_payment" : undefined;
  if (action === "return_to_bank") return from === "card_requested" || from === "card_link_sent" ? "awaiting_payment" : undefined;
  return undefined;
}

/**
 * Where a signed-in player must go (direct route enforcement). Old-flow players and players with no new-flow record are never redirected. A new-flow player whose status allows only
 * the payment screen goes to `/player/payment`. From Proof uploaded (bank transfer) and from Funds received (card players never pass Proof uploaded) the invoice details come first
 * (`/player/invoice-details`, issue #176); then Steps 1 to 5 open. A rejected first proof is Awaiting payment again: locked, with what the player sent kept. Issue #180: the Terms of
 * Service are accepted in the "I sent it" tick of the proof upload (or not at all for a card link a funds reviewer issued), so they no longer gate the payment screen.
 */
export function playerGate(record: { flowVersion: number; status: string; invoiceDetails: boolean } | null): "/player/payment" | "/player/invoice-details" | null {
  if (!record || record.flowVersion !== 2) return null;
  if ((PAYMENT_ONLY as readonly string[]).includes(record.status)) return "/player/payment";
  // Issue #176: after the payment, the compulsory invoice details screen (no skip, no close) until they are sent. Card players meet it at Funds received.
  return (record.status === "proof_uploaded" || record.status === "funds_received") && !record.invoiceDetails ? "/player/invoice-details" : null;
}

/** `playerGate` in SQL (alias `s`; issue #438: moved here from the window reads so the staff inbox can use it): old-flow passes; new-flow is not payment-only and, after the payment, has sent the invoice details. */
export const GATE_SQL = `(s.flow_version <> 2 OR (s.status NOT IN (${PAYMENT_ONLY.map(status => `'${status}'`).join(", ")})
  AND NOT (s.status IN ('proof_uploaded', 'funds_received') AND NOT EXISTS (SELECT 1 FROM invoice_details d WHERE d.submission_id = s.id))))`;

/* ---------- Pricing ---------- */

/**
 * The price block. Issue #174: the agreed price is the price; there is no worked-out "standard price" or "saving" any more. `btMinor` is the total the chosen option asks for
 * (the full price, the two split payments, or the Custom instalments); `standardMinor` keeps the full price (what a card payment in full charges); `savingMinor` is always 0
 * (the columns stay for the plans saved before). The server always calls this; a standard price sent by a browser is never read.
 */
export type Pricing = { btMinor: number; standardMinor: number; savingMinor: number };
export function pricing(btMinor: number, fullMinor: number = btMinor): Pricing {
  return { btMinor, standardMinor: fullMinor, savingMinor: 0 };
}
/**
 * The full price of an offer (one payment), what "I paid in full" and the letter's "Or pay in full" line charge. Issue #174 (Price Book): `standard_price_minor` holds the full
 * price and `bt_price_minor` the total of the chosen option (a split may cost more), with no saving. A plan saved before #174 has a saving: its standard price was the old
 * worked-out card price, and its full price is the bank transfer price.
 */
export const fullPriceMinor = (plan: { bt_price_minor: number; standard_price_minor: number; saving_minor: number }) =>
  plan.saving_minor > 0 || plan.standard_price_minor <= 0 ? plan.bt_price_minor : plan.standard_price_minor;
/** Default split 50/50 (item 14). An odd cent goes to the first amount. */
export function defaultSplit(btMinor: number): { firstMinor: number; secondMinor: number } {
  const firstMinor = Math.ceil(btMinor / 2);
  return { firstMinor, secondMinor: btMinor - firstMinor };
}
/** Issue #908: a plain Split's second payment is due this many days (6 weeks) after the first payment, unless a date is stored. */
export const SPLIT_DAYS = 42;
/** The days a payer always has between seeing the second payment and its due date, and from which the payment is asked for before that date. */
export const NOTICE_DAYS = 7;

/** "€2,500.00" or "€2,500.50": money always shows two decimals. */
export function euro(minor: number): string {
  const value = minor / 100;
  return `€${value.toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
/**
 * The currency's symbol, used for every money value in the onboarding flow (portal, emails, PDF): € £ $, and A$ / CA$ so the other dollars stay distinct.
 * Falls back to the code for a currency without a symbol.
 */
export function currencySign(currency: string): string {
  try { return new Intl.NumberFormat("en", { style: "currency", currency, currencyDisplay: "symbol" }).formatToParts(0).find(part => part.type === "currency")?.value ?? currency; }
  catch { return currency; }
}
/** An amount with its currency symbol and two decimals: "€2,500.00", "£1,063.50", "$2,700.00". */
export function withSign(amount: number, currency: string): string {
  const sign = currencySign(currency), digits = amount.toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return /^[A-Z]{3}$/.test(sign) ? `${sign} ${digits}` : `${sign}${digits}`;
}
/** An amount in another currency, whole units: "$2,710", "£1,063". */
export const money = (units: number, currency: string) => currency === "EUR" ? euro(units * 100) : withSign(units, currency);
import { longDate } from "./dates";
/** "2026-12-20" to "December 20, 2026" (lib/dates). */
export { longDate };
/** YYYY-MM-DD plus whole days. */
export function addDays(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}
/** Today in the business time zone, YYYY-MM-DD. */
export function todayIn(zone: string, nowMs: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(nowMs));
}

/* ---------- Reference (item 3) ---------- */

/** No 0, O, 1, I or L, so a code read aloud or copied by hand is not misread. */
export const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const CODE_PATTERN = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/;
/** A random 6-character public code. `random` returns bytes (crypto.getRandomValues in the Worker). Uniqueness is the database's UNIQUE index; a clash is retried. */
export function publicCode(random: (bytes: Uint8Array) => Uint8Array = bytes => crypto.getRandomValues(bytes)): string {
  const bytes = random(new Uint8Array(6));
  // 31 symbols: the modulo bias on a byte is small and a reference is not a secret.
  return [...bytes].map(byte => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("");
}
export const paymentReference = (code: string) => `FXP-${code}`;

/* ---------- Country and currency (item 17) ---------- */

/** Issue #175: the currencies FXP can receive, in the order the payment screen lists them. Bank details can be stored for each. */
export const BANK_CURRENCIES = RECEIVABLE_CURRENCIES;
export type BankCurrency = ReceivableCurrency;
const EURO_COUNTRIES = ["ad", "at", "be", "hr", "cy", "ee", "fi", "fr", "de", "gr", "ie", "it", "xk", "lv", "lt", "lu", "mt", "mc", "me", "nl", "pt", "sm", "sk", "si", "es", "va", "ax", "gp", "gf", "mq", "yt", "re", "bl", "mf", "pm"];
const COUNTRY_CURRENCY: Record<string, BankCurrency> = {
  ...Object.fromEntries(EURO_COUNTRIES.map(iso => [iso, "EUR" as const])),
  us: "USD", pr: "USD", gu: "USD", vi: "USD", as: "USD", mp: "USD", ec: "USD", sv: "USD", pa: "USD",
  gb: "GBP", gg: "GBP", je: "GBP", im: "GBP", au: "AUD", cx: "AUD", cc: "AUD", nf: "AUD", ca: "CAD",
  nz: "NZD", ck: "NZD", nu: "NZD", pn: "NZD", tk: "NZD", sg: "SGD", ae: "AED", il: "ILS", mx: "MXN",
};
export const COUNTRIES = phoneCountries.map(country => ({ value: country.iso.toUpperCase(), label: country.name }));
/** The settlement currency set from the country: its local currency when FXP can receive it, else EUR. */
export const settlementCurrency = (country: string): BankCurrency => COUNTRY_CURRENCY[country.toLowerCase()] ?? "EUR";
export const countryName = (iso: string) => phoneCountries.find(country => country.iso === iso.toLowerCase())?.name ?? iso;

/**
 * One currency's bank details, as the admin stores them in the settings. All text; never logged. Issue #428: `intermediaryBank` and `intermediaryBic` are optional (the EUR
 * SWIFT account's intermediary bank); details saved before have neither and read as before.
 */
export type BankDetails = { accountName: string; bankName: string; accountNumber: string; routing: string; address: string; intermediaryBank?: string; intermediaryBic?: string };
/** The five fields every account has, in display order. */
export const BANK_FIELDS: readonly { key: keyof BankDetails; label: string; required: boolean }[] = [
  { key: "accountName", label: "Account name", required: true }, { key: "bankName", label: "Bank", required: true },
  { key: "accountNumber", label: "IBAN or account number", required: true }, { key: "routing", label: "BIC, SWIFT, sort code, routing, BSB or transit", required: false },
  { key: "address", label: "Bank address", required: false },
];
/** Issue #428: the intermediary bank fields, entered on the EUR SWIFT account and shown after the five fields when they are set. */
export const INTERMEDIARY_FIELDS: readonly { key: keyof BankDetails; label: string; required: boolean }[] = [
  { key: "intermediaryBank", label: "Intermediary bank", required: false }, { key: "intermediaryBic", label: "Intermediary BIC/SWIFT", required: false },
];
/** Every field a player can see, in display order: the five, then the intermediary bank when set. */
export const BANK_DISPLAY_FIELDS = [...BANK_FIELDS, ...INTERMEDIARY_FIELDS] as const;
/** The label and value rows of an account, in display order; empty values are left out. */
export const bankRows = (details: BankDetails) => BANK_DISPLAY_FIELDS.map(field => ({ label: field.label, value: (details[field.key] ?? "").trim() })).filter(row => row.value);
export const bankDetailsSchema = z.strictObject({
  accountName: z.string().trim().min(1).max(200), bankName: z.string().trim().min(1).max(200), accountNumber: z.string().trim().min(1).max(100),
  routing: z.string().trim().max(100), address: z.string().trim().max(300),
  intermediaryBank: z.string().trim().max(200).optional(), intermediaryBic: z.string().trim().max(100).optional(),
}).transform(({ intermediaryBank, intermediaryBic, ...rest }) => ({ ...rest, ...(intermediaryBank ? { intermediaryBank } : {}), ...(intermediaryBic ? { intermediaryBic } : {}) }));
/**
 * Issue #428: the second EUR account. `bank:EUR` stays the SEPA account; `bank:EUR:swift` (key `EUR:swift` in the settings' `banks`) is the optional SWIFT account for players
 * paying from outside the SEPA zone. It is set only next to a SEPA account.
 */
export const EUR_SWIFT = "EUR:swift";
export type BankKey = BankCurrency | typeof EUR_SWIFT;
/** Every settings key, in the Payment settings order: the SWIFT account right after the SEPA one. */
export const BANK_KEYS: readonly BankKey[] = ["EUR", EUR_SWIFT, ...BANK_CURRENCIES.filter(currency => currency !== "EUR")];
export const isBankKey = (value: string): value is BankKey => (BANK_KEYS as readonly string[]).includes(value);
/**
 * Issue #428: the EUR account a player is shown first, and whether a second one exists. Without a SWIFT account: the SEPA one, as before. With both: the player's default
 * (`defaultEurAccount`, by country).
 */
export function eurAccountFor(banks: Partial<Record<string, BankDetails>>, country: string | null | undefined): { account: EurAccount; details: BankDetails; other: boolean } | null {
  const sepa = banks.EUR, swift = banks[EUR_SWIFT];
  if (!sepa) return null;
  if (!swift) return { account: "sepa", details: sepa, other: false };
  const account = defaultEurAccount(country);
  return { account, details: account === "swift" ? swift : sepa, other: true };
}
/** Units of a currency per 1 EUR, as the admin sets it: a positive decimal. */
export const rateOk = (value: string) => /^\d{1,6}(\.\d{1,6})?$/.test(value) && Number(value) > 0;
/** The rate in millionths (a rate with up to 6 decimals, `rateOk`), exact. */
const microRate = (rate: string) => { const [whole, fraction = ""] = rate.split("."); return BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, "0").slice(0, 6) || "0"); };
/** The euro amount in another currency at the fixed rate, rounded up to the next whole unit (item 17). */
export function convertUp(eurMinor: number, rate: string): number {
  // Work in millionths of the rate so 1.0843 is exact.
  const [whole, fraction = ""] = rate.split(".");
  const micro = BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, "0").slice(0, 6) || "0");
  const product = BigInt(eurMinor) * micro, unit = 100n * 1_000_000n;
  return Number((product + unit - 1n) / unit);
}

/** A transfer received in a currency (minor units) in EUR cents at the locked rate (units per 1 EUR), rounded down. An exact quote always covers its euro amount (the quote rounds up). */
export function toEurMinor(localMinor: number, perEur: string): number {
  return Number((BigInt(localMinor) * 1_000_000n) / microRate(perEur));
}
/** 1 ÷ rate (units per 1 EUR to EUR per unit), rounded down to 10 decimals (lib/fx). */
export { invertRate };

/* ---------- Rates locked on the offer (issue #180) ---------- */

/**
 * The rates locked on an offer (`payment_plans.fx_rates_json`, lib/fx): issue #175 takes them from Airwallex when the offer is made or reopened. `rates` is 1 unit of the currency
 * in EUR; `perEur` is units per 1 EUR, which the quotes use.
 */
export type { LockedRates };
/**
 * Issue #180: the JSON to lock from the admin's fx: settings, or null when there is none. Since issue #175 only a caller without an exchange-rate source (tests) uses it; the Worker
 * always takes the Airwallex rates.
 */
export function lockRates(settingsRates: Partial<Record<string, string>>, takenAt: string): string | null {
  const perEur = Object.fromEntries(BANK_CURRENCIES.filter(currency => currency !== "EUR" && settingsRates[currency] && rateOk(settingsRates[currency]!)).map(currency => [currency, settingsRates[currency]!]));
  if (!Object.keys(perEur).length) return null;
  const locked: LockedRates = { rates: Object.fromEntries(Object.entries(perEur).map(([currency, rate]) => [currency, invertRate(rate)])), perEur, takenAt, source: "settings" };
  return JSON.stringify(locked);
}
/**
 * The rates an offer pays at, as units per 1 EUR by currency (EUR itself is never listed). A locked offer reads `fx_rates_json`; an older offer has at most the one rate fixed on
 * its first view (`fx_currency`, `fx_rate`); none: EUR only.
 */
export function lockedRatesOf(plan: { fx_rates_json?: string | null; fx_currency?: string | null; fx_rate?: string | null }): Partial<Record<BankCurrency, string>> {
  if (plan.fx_rates_json) {
    try {
      const locked = JSON.parse(plan.fx_rates_json) as Partial<LockedRates>;
      return Object.fromEntries(Object.entries(locked.perEur ?? {}).filter(([currency, rate]) => currency !== "EUR" && (BANK_CURRENCIES as readonly string[]).includes(currency) && typeof rate === "string" && rateOk(rate))) as Partial<Record<BankCurrency, string>>;
    } catch { return {}; }
  }
  return plan.fx_currency && plan.fx_rate && rateOk(plan.fx_rate) && (BANK_CURRENCIES as readonly string[]).includes(plan.fx_currency) ? { [plan.fx_currency]: plan.fx_rate } as Partial<Record<BankCurrency, string>> : {};
}
/** Issue #257: the fixed amounts locked on an offer (`fx_rates_json.fixed`), by currency then EUR cents. Empty for a live-rate offer or an older one. */
export function fixedQuotesOf(plan: { fx_rates_json?: string | null }): Partial<Record<string, FixedQuotes>> {
  if (!plan.fx_rates_json) return {};
  try {
    const fixed = (JSON.parse(plan.fx_rates_json) as Partial<LockedRates>).fixed;
    if (!fixed || typeof fixed !== "object") return {};
    return Object.fromEntries(Object.entries(fixed).filter(([currency]) => currency !== "EUR" && (BANK_CURRENCIES as readonly string[]).includes(currency)).map(([currency, quotes]) => [currency,
      Object.fromEntries(Object.entries(quotes ?? {}).filter(([eur, local]) => /^[1-9]\d{0,11}$/.test(eur) && Number.isSafeInteger(local) && local > 0))]));
  } catch { return {}; }
}
/**
 * A euro amount in a currency at the locked rate, in that currency's minor units: EUR as is, any other rounded up to the nearest 5 whole units (issue #175). Undefined without a locked rate.
 * Issue #257: an amount with a fixed price locked for the currency (`fixed`, from `fixedQuotesOf`) is that fixed amount, as the admin set it.
 */
export function quoteMinor(eurMinor: number, currency: string, perEur: Partial<Record<string, string>>, fixed?: Partial<Record<string, FixedQuotes>>): number | undefined {
  if (currency === "EUR") return eurMinor;
  const set = fixed?.[currency]?.[String(eurMinor)];
  if (typeof set === "number" && set > 0) return set;
  const rate = perEur[currency];
  return rate ? quoteUnits(eurMinor, rate) * 100 : undefined;
}
/** The local total of several EUR payments: each one quoted on its own (`quoteMinor`), then added. The email's Total and the letter PDF's "You pay" both read this, so they match the payment rows. Undefined when any payment has no quote. */
export function quoteTotalMinor(eurMinors: readonly number[], currency: string, perEur: Partial<Record<string, string>>, fixed?: Partial<Record<string, FixedQuotes>>): number | undefined {
  let total = 0;
  for (const eurMinor of eurMinors) { const quote = quoteMinor(eurMinor, currency, perEur, fixed); if (quote === undefined) return undefined; total += quote; }
  return total;
}
/**
 * Issue #257: the EUR value of an amount received in a currency. Exactly a fixed amount locked on the offer: its EUR price (so a fixed-price payment reconciles to the euro). Anything
 * else: `toEurMinor` at the locked rate (for a fixed currency, the rate implied by the fixed full price).
 */
export function receivedEurMinor(localMinor: number, currency: string, perEur: string, fixed?: Partial<Record<string, FixedQuotes>>): number {
  const match = Object.entries(fixed?.[currency] ?? {}).find(([, local]) => local === localMinor);
  return match ? Number(match[0]) : toEurMinor(localMinor, perEur);
}
/** An amount in minor units with its currency's sign and two decimals. */
export const moneyMinor = (minor: number, currency: string) => currency === "EUR" ? euro(minor) : withSign(minor / 100, currency);

/**
 * The bank details the screen shows (issue #180): every currency with FXP bank details and a locked rate (EUR always), in the PDF order, each with the amount or amounts to transfer
 * at the locked rate. `primary` is the offer currency: the player's settlement currency when it can be paid, else EUR. All amounts are worked out here, on the server, so a currency
 * switch on the screen needs no request and cannot change the price.
 */
/**
 * Issue #428: on EUR with both accounts set, `swift` is the SWIFT account (`details` stays SEPA) and `route` the one the player opens on, by country. Without a SWIFT account
 * neither is set and EUR shows as one account, as before.
 */
export type BankBlock = { currency: BankCurrency; details: BankDetails; amounts: string[]; primary: boolean; swift?: BankDetails; route?: EurAccount };
export function payableCurrencies(stored: Partial<Record<BankCurrency, unknown>>, perEur: Partial<Record<string, string>>): BankCurrency[] {
  return BANK_CURRENCIES.filter(currency => stored[currency] && (currency === "EUR" || !!perEur[currency]));
}
export const offerCurrencyOf = (settlement: string, stored: Partial<Record<BankCurrency, unknown>>, perEur: Partial<Record<string, string>>): BankCurrency => {
  const payable = payableCurrencies(stored, perEur);
  return (payable as string[]).includes(settlement) ? settlement as BankCurrency : "EUR";
};
export function bankBlocks(stored: Partial<Record<BankKey, BankDetails>>, input: { settlement: string; rates: Partial<Record<string, string>>; amountsMinor: number[]; fixed?: Partial<Record<string, FixedQuotes>>; country?: string | null }): BankBlock[] {
  const primary = offerCurrencyOf(input.settlement, stored, input.rates), swift = stored[EUR_SWIFT];
  return payableCurrencies(stored, input.rates).map(currency => ({
    currency, details: stored[currency]!, primary: currency === primary,
    amounts: input.amountsMinor.map(minor => moneyMinor(quoteMinor(minor, currency, input.rates, input.fixed)!, currency)),
    ...(currency === "EUR" && swift ? { swift, route: defaultEurAccount(input.country) } : {}),
  }));
}
/** The currency whose rate is fixed when the instructions first show: the player's local currency when FXP has details and a rate for it, else none (EUR). */
export const fxCurrencyFor = (settlement: string, stored: Partial<Record<BankCurrency, unknown>>, rates: Partial<Record<string, string>>) =>
  settlement !== "EUR" && stored[settlement as BankCurrency] && rates[settlement] && rateOk(rates[settlement]!) ? settlement : null;

/* ---------- Setup form ---------- */

export const PACKAGES = [{ value: "one_window", label: "One Window" }, { value: "two_window", label: "Two Window" }] as const;
export const packageLabel = (value: string) => PACKAGES.find(item => item.value === value)?.label ?? value;
export const packageKey = (value: string) => PACKAGES.find(item => item.value === value || item.label === value)?.value ?? value;
/** The old form's program for each package, so the answers keep their shape for GHL and the lists. */
export const PACKAGE_PROGRAM: Record<string, string> = { one_window: "Single Window", two_window: "Double Window" };
/** Issue #174: Full (one payment at the full price), Split (the Price Book's two payments) and Custom (the closer enters every amount and date; needs approval). */
export const PAYMENT_OPTIONS = [{ value: "full", label: "Full" }, { value: "split", label: "Split" }, { value: "custom", label: "Custom" }] as const;

/** What the closer types on the setup form. Strings, like the onboarding answers. Issue #152 adds the letter fields (`LetterAnswers`, lib/letter-fields.ts). */
/**
 * What the closer types on the setup form. Strings, like the onboarding answers. Issue #152 adds the letter fields (`LetterAnswers`, lib/letter-fields.ts). Issue #173 adds the
 * lead (`leadContactId`, the GHL contact picked in the lead search), the offer currency, the expiry preset, the VAT question, the player's profile from the lead (date of birth,
 * passports, up to 3 positions) and the payer choice ("Player is paying", ticked = "yes"; else Parent or Someone else).
 */
export type SetupAnswers = LetterAnswers & PathwayAnswers & {
  package: string; windows: string; paymentOption: string; btPrice: string;
  /** Issue #174: the Price Book row (program and price dropdowns), the "Custom amount" override of the full price, and a Custom plan's instalments (JSON of `InstalmentAnswer[]`). */
  priceRowId: string; customAmount: string; instalments: string;
  splitFirst: string; splitSecond: string;
  offerExpiresOn: string; expiryPreset: string; country: string; currency: string; euHome: string; leadContactId: string;
  dateOfBirth: string; passports: string; positions: string;
  payerIsPlayer: string; payerKind: string; payerName: string; payerEmail: string; payerPhoneCountry: string; payerWhatsappNational: string;
  /** Issue #686: the optional Billing details (the payer's address), each "" when not given. */
  billingStreet: string; billingCity: string; billingPostcode: string; billingCountry: string;
};
export const emptySetup = (): SetupAnswers => ({
  package: "", windows: "", paymentOption: "full", btPrice: "", priceRowId: "", customAmount: "", instalments: "", splitFirst: "", splitSecond: "", offerExpiresOn: "", expiryPreset: "", country: "", currency: "", euHome: "",
  leadContactId: "", dateOfBirth: "", passports: "", positions: "",
  payerIsPlayer: "", payerKind: "", payerName: "", payerEmail: "", payerPhoneCountry: "us", payerWhatsappNational: "", billingStreet: "", billingCity: "", billingPostcode: "", billingCountry: "",
  ...emptyLetterAnswers(), ...emptyPathwayAnswers(),
});
/** The player's contact details from the answers: the payer when "Player is paying" is ticked. */
export type SetupPlayer = { firstName: string; lastName: string; email: string; phoneCountry: string; whatsappNational: string };

const toMinor = (text: string) => { const [whole, fraction = ""] = normalizeAmount(text).split("."); return Number(whole) * 100 + Number(fraction.padEnd(2, "0")); };

/** The setup as the server stores it, every money value recalculated. */
export type Setup = {
  package: "one_window" | "two_window"; windows: string; paymentOption: "full" | "split" | "custom"; price: Pricing;
  split: { firstMinor: number; secondMinor: number; dueDate: string | null } | null; custom: boolean;
  /**
   * Issue #174: the Price Book row the price came from (null on the legacy path without a book), whether the closer overrode it (a custom amount, edited instalments or a Custom
   * plan: `custom` is then true and the offer waits for approval), and a Custom plan's schedule (2 to 4 instalments for a new save since issue #506, in date order). For a Custom plan `split` holds the first
   * instalment and the rest summed, so the stored split still adds up to the total.
   */
  priceRow: { id: string; listName: string } | null; override: boolean; schedule: { amountMinor: number; dueOn: string }[] | null;
  offerExpiresOn: string; country: string; settlementCurrency: BankCurrency; payer: { name: string; email: string; whatsapp: string };
  /** Issue #686: the closer's Billing details (saved in `plan_billing`), or null when the closer gave none. */
  billing: BillingDetails | null;
  /** Issue #173: who pays, the GHL contact picked in the lead search (null when none was picked), the expiry preset, the VAT answer and the player's profile. */
  payerKind: "player" | "parent" | "other"; leadContactId: string | null; expiryPreset: string; euHome: "yes" | "no" | "not_sure";
  profile: { dateOfBirth: string; passports: string; positions: string[] };
  /** Issue #152: the letter fields and the offer deadline (UTC instant, zone). The case study is resolved against the library by the server (onboarding.ts). */
  letter: LetterSetup;
  /**
   * Issue #223: the Pathway section (saved in `plan_pathway`), with the letter version worked out by the server and the One Window and Two Window full prices of the closer's list
   * (null only without a Price Book, the legacy path).
   */
  planPathway: Pathway & { oneWindowMinor: number | null; twoWindowMinor: number | null };
};

/**
 * Keys a browser may send that the server ignores (it recalculates them). Issue #186: `splitDueDate` (the closer's old "Second due date" field) is ignored, not rejected: the
 * player picks the second payment date in the portal (issue #758: a new registration has none to pick). Issue #198: `goal` and `letterGoal` (the old goal dropdown and "In their words", from a form opened before the release) are
 * ignored too; the goal fields replace them. Issue #658: `nationality` (the removed Nationality field) is ignored the same way and is not stored. Issue #789: so is `window2Months` (the removed Window 2 timing). Issue #790: so is `targetCountry` (the removed Target country). Issue #791: so is `routeConfirmed` (the removed route tick).
 */
export const IGNORED_SETUP_KEYS: readonly string[] = ["standardPrice", "saving", "splitDueDate", "goal", "letterGoal", "nationality", "window2Months", "targetCountry", "routeConfirmed"];
/** Issue #686: the Billing details country list, with "Not given" first so a picked country can be cleared. */
export const BILLING_COUNTRY_OPTIONS = [{ value: "", label: "Not given" }, ...COUNTRIES];
/** Issue #686: the setup key of each Billing details field. */
export const BILLING_KEYS = { street: "billingStreet", city: "billingCity", postcode: "billingPostcode", country: "billingCountry" } as const satisfies Record<keyof BillingDetails, keyof SetupAnswers>;
/** Validates the setup. `today` is the business date: the expiry cannot be in the past; `nowMs` checks the offer deadline is in the future. Errors are keyed by field. */
/**
 * Issue #174: `book` is the Price Book rows the signed-in account may offer (server/price-book.ts). With a book the price comes only from the chosen active row (the package
 * follows its program) and `btPrice` is ignored; without one (the legacy path, kept for older tests and the seed) the closer's typed price is used.
 */
export function validateSetup(input: unknown, today: string, nowMs: number, player?: SetupPlayer, book?: readonly PriceRow[], lines?: readonly StruggleLine[]): { ok: true; setup: Setup } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const sent = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  // A standard price or saving sent by a browser is dropped, never read: the server works them out from the bank transfer price.
  const raw = Object.fromEntries(Object.entries(sent).filter(([key]) => !IGNORED_SETUP_KEYS.includes(key)));
  const allowed = new Set(Object.keys(emptySetup()));
  if (Object.keys(raw).some(key => !allowed.has(key))) return { ok: false, errors: { setup: "Check the form and try again." } };
  const s = { ...emptySetup(), ...Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, typeof value === "string" ? value.trim() : ""])) } as SetupAnswers;
  if (typeof sent.targetCountry === "string" && sent.targetCountry && s.targetRegions) s.pathway = withRegionsForCountry(s.pathway, countryName(sent.targetCountry), keyList(s.targetRegions));
  // Issue #173 (5.5, 5.6): the offer ends at 23:59 in the player's country; the zone comes from the country, never from the browser. A preset sets the date from now.
  const countryKnown = phoneCountries.some(country => country.iso === s.country.toLowerCase());
  if (countryKnown) { s.offerZone = countryZone(s.country); s.offerExpiresTime = OFFER_END_TIME; }
  if (s.expiryPreset && !isExpiryPreset(s.expiryPreset)) errors.expiryPreset = "Choose 48 hours, 72 hours, 7 days or a custom date.";
  else if (countryKnown) s.offerExpiresOn = presetExpiryDate(s.expiryPreset, nowMs, s.offerZone) ?? s.offerExpiresOn;
  if (!s.currency) s.currency = settlementCurrency(s.country);
  if (!currencyOk(s.currency)) errors.currency = "Choose the offer currency.";
  if (!vatOk(s.euHome)) errors.euHome = "Answer whether the player's permanent home address is in the EU.";
  if (s.leadContactId && !LEAD_ID.test(s.leadContactId)) errors.leadContactId = "Search the lead again.";
  // Issue #360 (R2 §2.2): the date of birth is required; the parent rule and the CV depend on it.
  if (!s.dateOfBirth) errors.dateOfBirth = "Enter the player's date of birth.";
  else if (!dateOk(s.dateOfBirth) || s.dateOfBirth >= today) errors.dateOfBirth = "Enter a real date of birth in the past.";
  // Issue #277: positions and passports come from the fixed lists only (codes); free text is refused. Issue #360: a set that breaks the position rules (slots, blocked pairs)
  // is refused with the rule's reason, the same one the form shows.
  const passports = strictPassports(s.passports), positionCodes = strictPositions(s.positions);
  if (!passports.ok) errors.passports = passports.error;
  if (!positionCodes.ok) errors.positions = positionCodes.error;
  const positions: string[] = positionCodes.ok ? positionCodes.codes : [];
  // Issue #173 (5.2): ticked "Player is paying" copies the player's name, email and WhatsApp. Under 18, a parent pays.
  const minor = (ageOn(s.dateOfBirth, today) ?? 99) < 18;
  const playerPays = s.payerIsPlayer === "yes";
  if (playerPays && player) {
    s.payerName = [player.firstName, player.lastName].map(part => part.trim()).filter(Boolean).join(" "); s.payerEmail = player.email; s.payerPhoneCountry = player.phoneCountry; s.payerWhatsappNational = player.whatsappNational;
  }
  if (minor && (playerPays || s.payerKind !== "parent")) errors.payerIsPlayer = "The player is under 18, so a parent pays. Enter the parent's details.";
  else if (!playerPays && s.payerIsPlayer !== "" && !PAYER_KINDS.some(kind => kind.value === s.payerKind)) errors.payerKind = "Choose who pays.";
  // Issue #174: the row is resolved against the book; its program sets the package. Only an active row of this account's list counts. Issue #337: the price rules are `planPrice`,
  // shared with the staff plan change before payment.
  const money = planPrice(s, today, book), row = money.row;
  s.package = money.package;
  for (const [key, message] of Object.entries(money.errors)) errors[key] ??= message;
  // Issue #223: the Pathway section. The letter's "Window(s)" line is derived from window 1 and the program; a typed one is ignored. Two Window only needs the Two
  // Window program, and a Full letter needs both prices on the closer's list: the server copies them from the list, never from the browser.
  const path = validatePathway(s, today, s.package);
  // Issue #789: the ideal level is optional, so a value that is not text must not pass as "no level".
  if (raw.window2Level !== undefined && typeof raw.window2Level !== "string") errors.window2Level = WINDOW2_LEVEL_LIST_ERROR;
  for (const [key, message] of Object.entries(path.errors)) errors[key] ??= message;
  const prices = row && book ? listPrices(book, row) : { oneMinor: null, twoMinor: null };
  if (row && path.pathway?.version === "full" && (prices.oneMinor === null || prices.twoMinor === null)) errors.priceRowId ??= MISSING_PRICE_ERROR;
  if (path.pathway) s.windows = windowsText(s.package, s.window1);
  if (!dateOk(s.offerExpiresOn)) errors.offerExpiresOn = "Enter the offer expiry date.";
  else if (s.offerExpiresOn < today) errors.offerExpiresOn = "The offer expiry date cannot be in the past.";
  if (!phoneCountries.some(country => country.iso === s.country.toLowerCase())) errors.country = "Choose the player's country.";
  if (!s.payerName) errors.payerName = "Enter the payer's name.";
  else if (s.payerName.length > 240) errors.payerName = "Keep this under 240 characters.";
  if (!emailOk(s.payerEmail)) errors.payerEmail = minor ? "Enter the parent's email address." : "Enter a valid payer's email address.";
  const phoneProblem = validatePhone(s.payerPhoneCountry, s.payerWhatsappNational, true);
  if (phoneProblem) errors.payerWhatsappNational = phoneProblem;
  const letter = validateLetterSetup({ ...s, expiresOn: errors.offerExpiresOn ? "" : s.offerExpiresOn }, today, nowMs, lines);
  Object.assign(errors, letter.errors);
  // Issue #686: the Billing details are never required; a value that is given must pass the invoice screen's rules.
  const billing = billingSchema.safeParse({ street: s.billingStreet, city: s.billingCity, postcode: s.billingPostcode, country: s.billingCountry });
  if (!billing.success) for (const issue of billing.error.issues) errors[BILLING_KEYS[issue.path[0] as keyof BillingDetails]] ??= issue.message;
  const { split, custom, schedule, totalMinor, fullMinor } = money;
  if (Object.keys(errors).length) return { ok: false, errors };
  const country = phoneCountries.find(item => item.iso === s.payerPhoneCountry)!;
  return {
    ok: true,
    setup: {
      package: s.package as Setup["package"], windows: s.windows, paymentOption: s.paymentOption as Setup["paymentOption"], price: pricing(totalMinor, fullMinor), split, custom,
      priceRow: row ? { id: row.id, listName: row.listName } : null, override: custom, schedule,
      offerExpiresOn: s.offerExpiresOn, country: s.country.toUpperCase(), settlementCurrency: s.currency as BankCurrency,
      payerKind: playerPays ? "player" : s.payerKind === "parent" ? "parent" : "other", leadContactId: s.leadContactId || null, expiryPreset: s.expiryPreset || "custom",
      euHome: s.euHome as Setup["euHome"], profile: { dateOfBirth: s.dateOfBirth, passports: passports.ok ? passportsText(passports.codes) : "", positions },
      payer: { name: s.payerName, email: s.payerEmail.toLowerCase(), whatsapp: country.code + s.payerWhatsappNational.replace(/[\s().-]/g, "") }, letter: letter.setup!,
      billing: billing.success && billingGiven(billing.data) ? billing.data : null,
      planPathway: { ...path.pathway!, oneWindowMinor: prices.oneMinor, twoWindowMinor: prices.twoMinor },
    },
  };
}

/** The answers the price rules read: the closer form's, and the staff plan change's (issue #337). */
export type PriceAnswers = Pick<SetupAnswers, "package" | "paymentOption" | "btPrice" | "priceRowId" | "customAmount" | "instalments" | "splitFirst" | "splitSecond">;
/** The price the rules work out: the row, its program, the full price, the total, the split or Custom schedule, and whether it needs approval (`custom`). */
export type PlanPrice = { errors: Record<string, string>; row: PriceRow | undefined; package: string; split: Setup["split"]; custom: boolean; schedule: Setup["schedule"]; totalMinor: number; fullMinor: number };
/**
 * The closer form's price rules (issue #174), on their own: the Price Book row (its program is the package), Full, Split (the row's two payments, or the closer's own with a custom
 * amount) or Custom (2 to 4 dated instalments, issue #506), and the "Custom amount" override. `validateSetup` and `validatePlanChange` both use it, so a change follows the same rules.
 */
export function planPrice(s: PriceAnswers, today: string, book?: readonly PriceRow[]): PlanPrice {
  const errors: Record<string, string> = {};
  const row = book ? book.find(item => item.id === s.priceRowId && !item.archived) : undefined;
  if (book && !book.some(item => !item.archived)) errors.priceRowId = "No price list is assigned to you. Ask an admin to assign one in the Price Book.";
  else if (book && !row) errors.priceRowId = "Choose a price from your price list.";
  const pkg = row ? row.program : s.package;
  if (!PACKAGES.some(item => item.value === pkg)) errors.package = "Choose One Window or Two Window.";
  if (!PAYMENT_OPTIONS.some(item => item.value === s.paymentOption)) errors.paymentOption = "Choose Full, Split or Custom.";
  const btOk = book ? true : amountOk(s.btPrice);
  if (!btOk) errors.btPrice = "Enter the bank transfer price in euros, for example 2500.";
  if (s.customAmount && !amountOk(s.customAmount)) errors.customAmount = "Enter the custom amount in euros, for example 1500.";
  let split: Setup["split"] = null, custom = false, schedule: Setup["schedule"] = null, totalMinor = 0;
  // The full price: the custom amount when typed (an override), else the row's (or, without a book, the typed price). Full price and split total are separate amounts.
  const typedMinor = book ? 0 : btOk ? toMinor(s.btPrice) : 0, rowFull = row ? row.fullMinor : typedMinor;
  const customMinor = s.customAmount && amountOk(s.customAmount) ? toMinor(s.customAmount) : undefined;
  const fullMinor = customMinor ?? rowFull, override = customMinor !== undefined && customMinor !== rowFull;
  if (s.paymentOption === "full") totalMinor = fullMinor;
  else if (s.paymentOption === "split" && (row || (!book && btOk))) {
    // With a book: the row's two payments, unless the closer typed a custom amount; then both instalments are the closer's (and need approval). Without a book: the old 50/50 rule.
    const fallback = row ? { firstMinor: row.firstMinor, secondMinor: row.secondMinor } : defaultSplit(typedMinor);
    const editable = !book || customMinor !== undefined;
    const amount = (text: string, preset: number) => !editable ? preset : text ? (amountOk(text) ? toMinor(text) : undefined) : book ? undefined : preset;
    const first = amount(s.splitFirst, fallback.firstMinor), second = amount(s.splitSecond, fallback.secondMinor);
    if (first === undefined) errors.splitFirst = "Enter the first payment in euros.";
    if (second === undefined) errors.splitSecond = "Enter the second payment in euros.";
    if (!book && first !== undefined && second !== undefined && first + second !== typedMinor) errors.splitSecond = `The two amounts must add up to the bank transfer price of ${euro(typedMinor)}.`;
    if (first !== undefined && second !== undefined) {
      // Issue #186: no closer date; the player picks it in the portal, so a date never makes the split custom.
      split = { firstMinor: first, secondMinor: second, dueDate: null };
      totalMinor = first + second;
      custom = first !== fallback.firstMinor || second !== fallback.secondMinor;
    }
  } else if (s.paymentOption === "custom") {
    // Custom: the closer enters every amount and date (2 to MAX_INSTALMENTS, 4 since issue #506; dates after today and in order). Always flagged for approval (the funds approver's).
    const items = parseInstalments(s.instalments);
    if (items.length < 2 || items.length > MAX_INSTALMENTS) errors.instalments = `Enter 2 to ${MAX_INSTALMENTS} instalments, each with an amount and a due date.`;
    else {
      const parsed = items.map(item => ({ amountMinor: amountOk(item.amount) ? toMinor(item.amount) : 0, dueOn: item.dueOn }));
      const bad = parsed.findIndex((item, index) => item.amountMinor <= 0 || !dateOk(item.dueOn) || item.dueOn < today || (index > 0 && item.dueOn <= parsed[index - 1].dueOn));
      if (bad >= 0) errors.instalments = `Check instalment ${bad + 1}: an amount in euros and a due date from today, each date after the one before.`;
      else {
        schedule = parsed; totalMinor = parsed.reduce((sum, item) => sum + item.amountMinor, 0);
        split = { firstMinor: parsed[0].amountMinor, secondMinor: totalMinor - parsed[0].amountMinor, dueDate: parsed[1].dueOn };
      }
    }
  }
  custom = custom || override || s.paymentOption === "custom";
  return { errors, row, package: pkg, split, custom, schedule, totalMinor, fullMinor };
}

/* ---------- Staff plan change before payment (issue #337, PR D) ---------- */

/** The fields the plan change form sends: the price row (its program), the payment option and the amounts, as on the closer form. Nothing else may change. */
export const PLAN_CHANGE_KEYS = ["priceRowId", "paymentOption", "customAmount", "splitFirst", "splitSecond", "instalments"] as const;
/** The change as the server saves it: the stored payment option (a Custom plan is stored as a split with its schedule, as at setup). */
export type PlanChange = {
  package: Setup["package"]; paymentOption: "full" | "split"; chosenOption: Setup["paymentOption"]; price: Pricing; split: Setup["split"]; schedule: Setup["schedule"];
  custom: boolean; priceRow: { id: string; listName: string }; listPrices: { oneMinor: number | null; twoMinor: number | null };
};
/** What the plan's current state allows: its letter version ("two_only" needs the Two Window program) and whether it has a Pathway row (no Pathway: the program cannot change). */
export type PlanChangeContext = { package: string; letterVersion: string | null; hasPathway: boolean };
export const PROGRAM_LOCKED_ERROR = "This plan has no Pathway saved, so its program cannot change. Keep the same program.";
export const TWO_ONLY_ERROR = "This letter offers Two Window only. Choose a Two Window price.";

/**
 * Issue #337, PR D (acceptance criterion 1): a closer's or an admin's change of the program, the payment option and the amounts of an unpaid plan, checked with the closer form's
 * price rules (`planPrice`) against the price list of the person changing it. The offer deadline, the payment reference and every other answer stay as they are.
 */
export function validatePlanChange(input: unknown, today: string, book: readonly PriceRow[], context: PlanChangeContext): { ok: true; change: PlanChange } | { ok: false; errors: Record<string, string> } {
  const sent = (typeof input === "object" && input !== null && !Array.isArray(input) ? input : {}) as Record<string, unknown>;
  if (Object.keys(sent).some(key => !(PLAN_CHANGE_KEYS as readonly string[]).includes(key))) return { ok: false, errors: { change: "Only the program, the payment option and the amounts can change." } };
  const s = { ...emptySetup(), ...Object.fromEntries(PLAN_CHANGE_KEYS.map(key => [key, typeof sent[key] === "string" ? (sent[key] as string).trim() : ""])) } as SetupAnswers;
  if (!s.paymentOption) s.paymentOption = "full";
  const money = planPrice(s, today, book), errors = { ...money.errors };
  if (money.row && money.package !== context.package && !context.hasPathway) errors.priceRowId ??= PROGRAM_LOCKED_ERROR;
  if (money.row && context.letterVersion === "two_only" && money.package !== "two_window") errors.priceRowId ??= TWO_ONLY_ERROR;
  const prices = money.row ? listPrices(book, money.row) : { oneMinor: null, twoMinor: null };
  if (money.row && context.hasPathway && context.letterVersion !== "two_only" && (prices.oneMinor === null || prices.twoMinor === null)) errors.priceRowId ??= MISSING_PRICE_ERROR;
  if (Object.keys(errors).length || !money.row) return { ok: false, errors: Object.keys(errors).length ? errors : { priceRowId: "Choose a price from your price list." } };
  const chosen = s.paymentOption as Setup["paymentOption"];
  return {
    ok: true,
    change: {
      package: money.package as Setup["package"], paymentOption: chosen === "custom" ? "split" : chosen, chosenOption: chosen, price: pricing(money.totalMinor, money.fullMinor),
      split: money.split, schedule: money.schedule, custom: money.custom, priceRow: { id: money.row.id, listName: money.row.listName }, listPrices: prices,
    },
  };
}

/* ---------- Approved copy (PDF, verbatim with the player's amounts) ---------- */

/**
 * The second due date as the letter and the screen say it (item 14, issue #908): the date once it is known (a stored one, or 6 weeks after the first payment), else the 6-week rule.
 * Issue #186: a plan that needs the player's pick (`pickRequired`) says before the first payment that the player chooses the date in the portal.
 * Issue #359: `money` writes the amount in the agreed currency (the letter email); euros without it.
 */
export function secondDueText(plan: SecondDueInput & { splitSecondMinor: number }, dateText: (iso: string) => string = longDate, money: (minor: number) => string = euro, pickWhen = PICK_WHEN): string {
  const due = secondDueOn(plan);
  return `${money(plan.splitSecondMinor)} ${due ? `by ${dateText(due)}` : plan.rule !== "video" && plan.pickRequired ? pickWhen : RULE_WHEN[plan.rule]}`;
}
/** Issue #186: the second payment line of a plan whose date the player picks (letter and screens, before the pick). */
export const PICK_WHEN = "due on a date you choose in your portal, within 6 weeks";
/** Issue #908: the second payment line of a plain Split before the first payment. */
export const SPLIT_WHEN = "due within 6 weeks of your first payment";
export const VIDEO_WHEN = "due 7 days after you approve your highlight video";
/** The rule the plan's Acceptance Letter was written under. A plan keeps it for good. */
export type DueRule = "six_weeks" | "video" | "older";
const RULE_WHEN: Record<DueRule, string> = { six_weeks: SPLIT_WHEN, video: VIDEO_WHEN, older: "due 28 days after we receive your first payment" };
export type SecondDueInput = { splitDueDate: string | null; firstFundsOn: string | null; pickRequired?: boolean; rule: DueRule; fundsRecordedOn?: string | null; videoApprovedOn?: string | null };
/**
 * The second due date as a date, once known. A stored date (the player's pick, a funds reviewer's date, an approved change, a Custom plan's own date) always wins; else the rule
 * of the plan's letter. Issue #908: 6 weeks after the first payment, and never less than 7 days after Funds received, so a payment recorded late starts with its reminder. Letters
 * from before keep theirs: 7 days after the video approval, or 28 days after the first funds.
 */
export function secondDueOn(plan: SecondDueInput): string | null {
  const { splitDueDate, firstFundsOn: first, fundsRecordedOn: recorded, videoApprovedOn: approved } = plan, later = (a: string, b: string) => a > b ? a : b;
  if (splitDueDate) return splitDueDate;
  if (plan.rule === "video") return approved ? addDays(first ? later(first, approved) : approved, 7) : null;
  if (!first) return null;
  if (plan.rule === "older") return plan.pickRequired ? null : addDays(first, 28);
  return recorded ? later(addDays(first, SPLIT_DAYS), addDays(recorded, NOTICE_DAYS)) : addDays(first, SPLIT_DAYS);
}
/** The inputs of `secondDueOn` read off a stored plan besides its dates. The days are the player's. */
export function dueRule(plan: { second_due_rule?: DueRule; second_due_pick_required?: number; schedule_json?: string | null; video_approved_at?: string | null; funds_received_at?: string | null; offer_zone?: string | null; country?: string }) {
  const day = (at: string | null | undefined) => at ? todayIn(plan.offer_zone || countryZone(plan.country ?? ""), Date.parse(at)) : null, stored = plan.second_due_rule ?? "older";
  const rule: DueRule = stored === "older" && plan.second_due_pick_required === 1 && plan.video_approved_at ? "video" : stored;
  return { rule: plan.schedule_json ? "older" as const : rule, videoApprovedOn: day(plan.video_approved_at), fundsRecordedOn: day(plan.funds_received_at) };
}

/* ---------- Issue #186: the player's second payment date ---------- */

/** The picker's range in days from the pick day (the offer zone's today): tomorrow to 6 weeks, with 4 weeks highlighted. */
export const PICK_MIN_DAYS = 1, PICK_MAX_DAYS = 42, PICK_HIGHLIGHT_DAYS = 28;
/** The picker's bounds and highlighted day for a pick made on `today` (YYYY-MM-DD in the offer's zone). */
export const pickBounds = (today: string) => ({ min: addDays(today, PICK_MIN_DAYS), max: addDays(today, PICK_MAX_DAYS), highlight: addDays(today, PICK_HIGHLIGHT_DAYS) });
/** A picked date the server accepts: a real date from tomorrow to 6 weeks after `today`. */
export const pickOk = (value: string, today: string) => { const bounds = pickBounds(today); return dateOk(value) && value >= bounds.min && value <= bounds.max; };
/** "Need a different date?": a requested date is after `today` and within a year; the reason is required, 1,000 characters or fewer. */
export const dueDateRequestSchema = z.strictObject({
  date: z.string().trim().refine(dateOk, "Choose the date you need."),
  reason: z.string().trim().min(1, "Tell us why you need a different date.").max(1000, "Keep this under 1,000 characters."),
});
/**
 * Issue #186: the second payment is overdue from the day after its due date until it is recorded in full. Pure: `second` is the payment now payable (null when there is none: paid
 * in full, not yet Funds received), `today` the day to judge on (YYYY-MM-DD). The due day itself is not overdue. The day-after flag and email (issue #599: `overdue_flag_at`, `second_payment_overdue`) are separate.
 * Opportunities Apply, when it is built, must use this in the UI and in the API.
 */
export const secondPaymentOverdue = (plan: { second: { dueOn: string | null; recorded: boolean } | null }, today: string) =>
  !!plan.second && !!plan.second.dueOn && !plan.second.recorded && plan.second.dueOn < today;

export type LetterPlan = { paymentOption: string; btPriceMinor: number; standardPriceMinor: number; savingMinor: number; splitFirstMinor: number | null; splitSecondMinor: number | null; splitDueDate: string | null; firstFundsOn: string | null;
  /** Issue #174: an approved Custom schedule, else null or absent. */ schedule?: readonly { amountMinor: number; dueOn: string }[] | null;
  /** Issue #186: the player picks the second date in the portal. */ pickRequired?: boolean; rule: DueRule; fundsRecordedOn?: string | null; videoApprovedOn?: string | null };
/** Issue #588 (R3 4.1): what the player pays in total: the Custom schedule's instalments, a split's two payments, else the price. Every "Investment" and "Total" reads this, never the full price of a split. */
export const planTotalMinor = (plan: Pick<LetterPlan, "paymentOption" | "btPriceMinor" | "splitFirstMinor" | "splitSecondMinor" | "schedule">): number =>
  planPaymentsMinor(plan).reduce((sum, minor) => sum + minor, 0);
/** The plan's payments in EUR cents, in order: the Custom schedule, a split's two payments, or the one full payment. */
export const planPaymentsMinor = (plan: Pick<LetterPlan, "paymentOption" | "btPriceMinor" | "splitFirstMinor" | "splitSecondMinor" | "schedule">): number[] =>
  plan.schedule?.length ? plan.schedule.map(part => part.amountMinor)
    : plan.paymentOption === "split" && plan.splitFirstMinor && plan.splitSecondMinor ? [plan.splitFirstMinor, plan.splitSecondMinor] : [plan.btPriceMinor];
/** Issue #359: a usable amount in minor units: a whole number above 0 (never null, NaN or a string). */
export const amountMinorOk = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value > 0;
/**
 * Issue #359 (fix first): what is missing for the Acceptance Letter's money, or null when every amount it shows is usable. The letter email is held while this is not null, so it
 * never shows "€NaN": `price` (the agreed price), `split` (a split's first or second payment, when the plan has them) or `instalments` (an amount of a Custom schedule).
 */
export type LetterPriceProblem = "price" | "split" | "instalments";
export function letterPriceProblem(plan: Pick<LetterPlan, "paymentOption" | "btPriceMinor" | "splitFirstMinor" | "splitSecondMinor" | "schedule">): LetterPriceProblem | null {
  if (!amountMinorOk(plan.btPriceMinor)) return "price";
  if (plan.schedule?.length) return plan.schedule.every(item => amountMinorOk(item?.amountMinor)) ? null : "instalments";
  if (plan.paymentOption === "split" && (plan.splitFirstMinor !== null || plan.splitSecondMinor !== null) && !(amountMinorOk(plan.splitFirstMinor) && amountMinorOk(plan.splitSecondMinor))) return "split";
  return null;
}
/** Issue #359: the alert's words for each missing amount. */
export const LETTER_PRICE_PROBLEM_TEXT: Record<LetterPriceProblem, string> = {
  price: "the agreed price", split: "the first or second split payment amount", instalments: "an instalment amount of the Custom plan",
};
/** A Custom schedule as one sentence: "€800.00 by December 1, 2026, €800.00 by January 1, 2027 and €900.00 by February 1, 2027". */
export const scheduleText = (schedule: readonly { amountMinor: number; dueOn: string }[], dateText: (iso: string) => string = longDate) => {
  const parts = schedule.map(item => `${euro(item.amountMinor)} by ${dateText(item.dueOn)}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts.join("");
};
/**
 * The Acceptance Letter's price line, with this player's amounts and due date. Issue #174: the agreed price is the price, so there is no "standard price" or "saving" sentence;
 * the letter's "Or pay in full" line belongs to the letter story.
 */
export function priceLine(plan: LetterPlan): string {
  if (plan.schedule?.length) return `Payment plan by bank transfer: ${scheduleText(plan.schedule)}.`;
  if (plan.paymentOption === "split" && plan.splitFirstMinor && plan.splitSecondMinor)
    return `Split payment by bank transfer: ${euro(plan.splitFirstMinor)} now, ${secondDueText({ ...plan, splitSecondMinor: plan.splitSecondMinor })}.`;
  return `Your price: ${euro(plan.btPriceMinor)} by bank transfer.`;
}

/**
 * The terms version stored with each acceptance. Change it whenever the text below changes. 1.1: renamed from "Program Terms and refund policy" to "Terms of Service" (owner, 19 Nov).
 * 2.0 (issue #180, DRAFT until JAY approves it): bank transfer only, no standard-price saving, no card on request; accepted in the "I sent it" tick of the payment screen.
 * 2.1 (issue #908, owner, 31 Dec): when the second payment of a split is due.
 */
export const TERMS_VERSION = "terms-of-service-2.1-2026-12-31";
/** Issue #178: the public page that shows the Terms of Service (the letter's small print and, issue #180, the payment screen's "I sent it" tick link to it). */
export const TERMS_PATH = "/terms";
/** Issue #596 (spec 4.5): how the letter, the payment screen and the emails state the method. No "only", no card. */
export const PAYMENT_METHOD_LINE = "Payment is by bank transfer.";
/** The Terms of Service payment clause (issue #180 draft, for JAY's approval). */
export const PAYMENT_CLAUSE = "Payment is by bank transfer, in euros or in one of the other currencies on your payment screen at the rate locked on your offer. The price on your offer is the price you pay. Card payment is not available on request. Split payments are available by bank transfer only. The second payment of a split is due within 6 weeks of your first payment. If your Acceptance Letter or your payment screen gives another date, that date applies.";
/** The Terms of Service the player accepts with the "I sent it" tick (issue #180). The payment clause is the issue #180 draft; the other sections await the owner's final text. */
export const TERMS_OF_SERVICE: readonly { title: string; body: string }[] = [
  { title: "The program", body: "FUTXPERFORM builds your player profile, CV and highlight video and presents you to clubs during the window or windows in your Acceptance Letter. Work starts once we receive your payment." },
  { title: "Payment", body: PAYMENT_CLAUSE },
  { title: "Your payment reference", body: "Quote your payment reference on every transfer and send the exact amount on your payment screen, so we can match it to you. Message FXP first about any payment issue." },
  { title: "Refund policy", body: "Refunds follow the FXP refund policy for your program. Ask the team before you pay if anything about the program or the refund policy is unclear." },
  { title: "Accepting these terms", body: "You accept these Terms of Service when you confirm on your payment screen that you sent your payment." },
];
/** The final tick of the payment screen (issue #180, verbatim): the amount in the currency the player chose and the reference. The screen links "Terms of Service" to TERMS_PATH. */
export const sentTickLabel = (amount: string, reference: string) => `I sent ${amount} with reference ${reference} and agree to the Terms of Service`;

/** The closer line when the player asks for another way to pay (issue #180: no card on request; issue #596: no "only"). Shown to closers on the setup form, never to the player. */
export const CLOSER_CARD_LINE = `${PAYMENT_METHOD_LINE} Your payment screen shows your currency and others you can switch to. If a transfer is hard for you, tap 'Having trouble paying?' there and we'll help.`;
/** The help link under the bank details (issue #180). */
export const TROUBLE_LABEL = "Having trouble paying?";
/**
 * Issue #428: the Revolut card (issue #180) and its tag setting are gone; FXP's EUR is collected in Airwallex. "Having trouble paying?" keeps this line, the only place a player
 * reads "Revolut". The `revolut:tag` row stays in portal_settings, unused.
 */
export const WISE_OR_REVOLUT = "Pay with Wise or Revolut: send to the bank details above";
/* ---------- Card request (plan 2, PDF "Card request flow") ---------- */

/** The four reasons, in the PDF order and wording. */
export const CARD_REASONS = [
  { value: "no_international", label: "My bank doesn't allow international transfers" }, { value: "fees", label: "Transfer fees are too high" },
  { value: "prefer_card", label: "I'd prefer to pay by card" }, { value: "other", label: "Other" },
] as const;
export type CardReason = typeof CARD_REASONS[number]["value"];
export const cardReasonLabel = (value: string | null) => CARD_REASONS.find(item => item.value === value)?.label ?? "";
/** Issue #180: players can no longer request card payment (the API answers 410); requests made before stay readable with their reason. */
/** A Shopify invoice link as the admin pastes it: https only (the database checks it too). */
export const invoiceUrlOk = (value: string) => { try { const url = new URL(value); return url.protocol === "https:" && value.length <= 2000; } catch { return false; } };

/* ---------- Wording rule (PDF) ---------- */

/**
 * Problems in a text under the wording rule: never "extra" or "5% more" about card, and no card mention outside the allowed places. `cardAllowed` is true only for the card screens
 * of requests made before issue #180 and of a staff-issued card link, the Terms of Service payment clause and the closer line.
 */
export function wordingProblems(text: string, cardAllowed = false): string[] {
  const problems: string[] = [];
  if (/\bextra\b/i.test(text)) problems.push("says extra");
  if (/5\s*%\s*more|five per ?cent more/i.test(text)) problems.push("says 5% more");
  if (!cardAllowed && /\bcard\b/i.test(text)) problems.push("mentions card");
  return problems;
}

/* ---------- Admin actions ---------- */

export const PAYMENT_METHODS = [{ value: "bank_transfer", label: "Bank transfer" }, { value: "card", label: "Card (Shopify)" }] as const;
export const methodLabel = (value: string | null) => PAYMENT_METHODS.find(item => item.value === value)?.label ?? "Not recorded";
/** Issue #363 (R2 §5.1): where a bank transfer landed. Airwallex converts by itself; Revolut money in another currency needs a convert task for the team. */
export const RECEIVED_IN = [{ value: "airwallex", label: "Airwallex" }, { value: "revolut", label: "Revolut" }] as const;
export const RECEIVED_IN_VALUES = ["airwallex", "revolut"] as const;
export type ReceivedIn = (typeof RECEIVED_IN_VALUES)[number];
export const receivedInLabel = (value: string) => RECEIVED_IN.find(item => item.value === value)?.label ?? value;
const minorAmount = z.string().trim().refine(amountOk, "Enter the amount received.").transform(toMinor);
const isoDay = z.string().trim().refine(dateOk, "Enter the date the funds arrived.");
export const planActionSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("approve_split") }),
  z.strictObject({ action: z.literal("decline_split"), reason: z.string().trim().min(1, "Give a reason.").max(1000) }),
  z.strictObject({ action: z.literal("proof_checked"), paymentId: z.string().regex(/^[A-Za-z0-9-]{1,64}$/) }),
  z.strictObject({ action: z.literal("reject_proof"), paymentId: z.string().regex(/^[A-Za-z0-9-]{1,64}$/), reason: z.string().trim().min(1, "Give a reason the player can act on.").max(1000) }),
  z.strictObject({ action: z.literal("void_payment"), paymentId: z.string().regex(/^[A-Za-z0-9-]{1,64}$/), reason: z.string().trim().min(1, "Give the reason for voiding this recorded amount.").max(1000) }),
  z.strictObject({
    action: z.literal("record_payment"), seq: z.number().int().min(1).max(12), method: z.enum(["bank_transfer", "card"]),
    // Issue #180: the currency the transfer arrived in (EUR when left out); the amount is in that currency, its euro value at the rate locked on the offer.
    // Issue #176: with `receivedAmount`, `amount` is the euro value and `receivedAmount` what arrived in `currency` (for the invoice).
    amount: minorAmount, currency: z.enum(BANK_CURRENCIES).optional(), receivedOn: isoDay, shopifyOrder: z.string().trim().max(60).optional(),
    receivedAmount: z.string().trim().refine(amountOk, "Enter the amount received in that currency.").transform(toMinor).optional(),
    // Issue #363: the account a bank transfer landed in. Revolut money in another currency opens a convert task at once.
    receivedIn: z.enum(RECEIVED_IN_VALUES, "Choose where the money landed.").optional(),
  }).superRefine((value, ctx) => {
    if (value.method === "card" && !value.shopifyOrder) ctx.addIssue({ code: "custom", path: ["shopifyOrder"], message: "Enter the Shopify order number." });
    if (value.method === "card" && value.currency && value.currency !== "EUR") ctx.addIssue({ code: "custom", path: ["currency"], message: "Card payments are recorded in EUR." });
    if (value.method === "card" && value.receivedIn) ctx.addIssue({ code: "custom", path: ["receivedIn"], message: "Card payments are paid through Shopify." });
  }),
  // Issue #180: a funds reviewer issues one card payment link without a player request, at the full price (issue #596: no card fee), paid in full, with the reason.
  z.strictObject({ action: z.literal("issue_card_link"), invoiceUrl: z.string().trim().refine(invoiceUrlOk, "Paste the Shopify invoice link (https://…)."), reason: z.string().trim().min(1, "Give the reason for the card link.").max(1000, "Keep this under 1,000 characters.") }),
  z.strictObject({ action: z.literal("funds_received") }),
  z.strictObject({ action: z.literal("approve_card"), invoiceUrl: z.string().trim().refine(invoiceUrlOk, "Paste the Shopify invoice link (https://…).") }),
  // Issue #361: a reason from the fixed list (the player reads its sentence only) and an optional note for the team, never sent to the player.
  z.strictObject({ action: z.literal("decline_card"), reason: z.enum(CARD_DECLINE_REASON_VALUES, "Choose a reason."), note: z.string().trim().max(CARD_DECLINE_NOTE_MAX, "Keep this under 1,000 characters.").optional() }),
  z.strictObject({ action: z.literal("contact_first") }),
  z.strictObject({ action: z.literal("invoice_cancelled") }),
  z.strictObject({ action: z.literal("return_to_bank") }),
  // Review round 4, items 5 and 6: a funds reviewer restarts deliveries the retry jobs gave up on.
  z.strictObject({ action: z.literal("retry_activation") }),
  z.strictObject({ action: z.literal("retry_welcome") }),
  /** Issue #506: Retry GHL update on a payment's GHL write that failed for good (the deposit ID is its key). */
  z.strictObject({ action: z.literal("retry_ghl_write"), depositId: z.string().trim().min(1).max(128) }),
  /** Issue #506 (QA re-check): Mark resolved by hand, once GHL is set by hand for a write that needs a person or failed for good. `confirmed`: the page asked first (RESOLVE_GHL_CONFIRM). */
  z.strictObject({ action: z.literal("resolve_ghl_write"), depositId: z.string().trim().min(1).max(128), confirmed: z.literal(true) }),
  // Issue #186: a funds reviewer answers the player's "Need a different date?" request.
  z.strictObject({ action: z.literal("approve_due_date"), requestId: z.string().regex(/^[A-Za-z0-9-]{1,64}$/) }),
  z.strictObject({ action: z.literal("decline_due_date"), requestId: z.string().regex(/^[A-Za-z0-9-]{1,64}$/), reason: z.string().trim().min(1, "Give a reason the player can act on.").max(1000) }),
  // Issue #758: a funds reviewer sets the date agreed with the payer for a split's second payment, and turns its reminders off or on for this player.
  z.strictObject({ action: z.literal("set_second_date"), date: z.string().trim().refine(dateOk, "Choose the new date."), reason: z.string().trim().min(1, "Give the reason.").max(1000, "Keep this under 1,000 characters.") }),
  z.strictObject({ action: z.literal("second_reminders"), on: z.boolean() }),
  // Issue #176: a funds reviewer retries an invoice the job gave up on.
  z.strictObject({ action: z.literal("retry_invoice"), paymentId: z.string().regex(/^[A-Za-z0-9-]{1,64}$/) }),
]);
export type PlanActionBody = z.infer<typeof planActionSchema>;

/**
 * The amount due for a payment: the whole price for pay in full (issue #596: a card payment is the same price as a bank transfer, so after a card switch it is the full price
 * too), else the first or second split amount. Issue #178: a split paid in full ("I paid in full") is due as the full price in one payment (`fullPriceMinor`).
 * Issue #174: with a Custom schedule, instalment `seq` of the schedule (1 to 12).
 */
export function amountDueMinor(plan: { paymentOption: string; btPriceMinor: number; standardPriceMinor: number; savingMinor?: number; splitFirstMinor: number | null; splitSecondMinor: number | null; paidInFullCard: boolean;
  paidInFull?: boolean; schedule?: readonly { amountMinor: number }[] | null }, seq: number): number {
  if (plan.paidInFullCard || plan.paidInFull) return seq === 1 ? fullPriceMinor({ bt_price_minor: plan.btPriceMinor, standard_price_minor: plan.standardPriceMinor, saving_minor: plan.savingMinor ?? 0 }) : 0;
  if (plan.paymentOption !== "split") return seq === 1 ? plan.btPriceMinor : 0;
  if (plan.schedule?.length) return plan.schedule[seq - 1]?.amountMinor ?? 0;
  return (seq === 1 ? plan.splitFirstMinor : seq === 2 ? plan.splitSecondMinor : 0) ?? 0;
}
