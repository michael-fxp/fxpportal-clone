import { FOREIGN_CURRENCIES, ceilPerEur, invertRate, lockFromEurRates, normaliseRate, perEurOf, rateValid } from "@/lib/fx";
import { rateOk } from "@/lib/payment-plan";
import type { LockedRates } from "@/lib/fx";

/**
 * Issue #175: where an offer's rates come from. `ratesNow` returns every currency FXP can receive (except EUR) as 1 unit in EUR (`rates`) and units per 1 EUR (`perEur`), or throws. It never falls back to a stored,
 * stale or guessed rate: a failure stops the offer.
 */
export type FxSource = { ratesNow: () => Promise<LockedRates> };

export class FxUnavailable extends Error {}
/** The message a closer sees when the rates cannot be taken. */
export const FX_UNAVAILABLE = "The Airwallex exchange rates could not be loaded, so the offer was not created. Try again in a minute; if it keeps failing, tell an admin.";
export const FX_NOT_CONFIGURED = "The Airwallex exchange rates are not set up (no API credentials), so the offer was not created. Tell an admin.";

export type AirwallexConfig = { clientId?: string; apiKey?: string; baseUrl?: string; fetch?: typeof fetch; now?: () => number };
const DEFAULT_BASE = "https://api.airwallex.com";

/** The API base: AIRWALLEX_BASE_URL (the demo API on staging), else the live API. */
export const airwallexBase = (config: Pick<AirwallexConfig, "baseUrl">) => (config.baseUrl || DEFAULT_BASE).replace(/\/+$/, "");
/**
 * Airwallex login: POST /api/v1/authentication/login with x-client-id and x-api-key answers `{ token, expires_at }` (30 minutes). Null when the credentials are missing or the call
 * fails. Issue #344 (PR B) reuses it for the deposits and conversions.
 */
export async function airwallexLogin(config: AirwallexConfig): Promise<string | null> {
  if (!config.clientId || !config.apiKey) return null;
  const call = config.fetch ?? fetch;
  const login = await call(`${airwallexBase(config)}/api/v1/authentication/login`, { method: "POST", headers: { "x-client-id": config.clientId, "x-api-key": config.apiKey, "content-type": "application/json" } }).catch(() => null);
  const token = login?.ok ? ((await login.json().catch(() => null)) as { token?: string } | null)?.token : undefined;
  return typeof token === "string" && token ? token : null;
}

/**
 * Airwallex: POST /api/v1/authentication/login (x-client-id, x-api-key) for a token, then GET /api/v1/fx/rates/current?buy_currency=EUR&sell_currency=X for each currency.
 * The answer's `rate` is quoted for its `currency_pair`: "XEUR" is EUR per X (kept; perEur is its inverse rounded up), "EURX" is X per EUR (perEur rounded up; inverted for `rates`).
 * Missing credentials throw FxUnavailable(FX_NOT_CONFIGURED).
 */
export function airwallexSource(config: AirwallexConfig): FxSource {
  return {
    async ratesNow() {
      if (!config.clientId || !config.apiKey) throw new FxUnavailable(FX_NOT_CONFIGURED);
      const call = config.fetch ?? fetch, base = airwallexBase(config), takenAt = new Date((config.now ?? Date.now)()).toISOString();
      const token = await airwallexLogin(config);
      if (!token) throw new FxUnavailable(FX_UNAVAILABLE);
      const entries = await Promise.all(FOREIGN_CURRENCIES.map(async currency => {
        const response = await call(`${base}/api/v1/fx/rates/current?buy_currency=EUR&sell_currency=${currency}`, { headers: { authorization: `Bearer ${token}` } }).catch(() => null);
        const body = response?.ok ? (await response.json().catch(() => null)) as { rate?: number | string; currency_pair?: string } | null : null;
        const raw = body?.rate === undefined ? "" : typeof body.rate === "number" ? body.rate.toFixed(10) : String(body.rate).trim();
        if (!rateValid(raw)) throw new FxUnavailable(FX_UNAVAILABLE);
        const pair = String(body?.currency_pair ?? "").toUpperCase();
        if (pair === `EUR${currency}`) return [currency, invertRate(raw), ceilPerEur(raw)] as const;
        if (pair === `${currency}EUR`) return [currency, normaliseRate(raw), perEurOf(raw)] as const;
        throw new FxUnavailable(FX_UNAVAILABLE);
      }));
      return { rates: Object.fromEntries(entries.map(([currency, rate]) => [currency, rate])), perEur: Object.fromEntries(entries.map(([currency, , perEur]) => [currency, perEur])), takenAt, source: "airwallex" };
    },
  };
}

/** Fixed rates for tests and local development (FX_FAKE_RATES=on outside production). Never used in production. */
export const FAKE_RATES: Record<string, string> = { GBP: "1.17", USD: "0.92", CAD: "0.66", AUD: "0.6", NZD: "0.55", SGD: "0.69", AED: "0.25", ILS: "0.25", MXN: "0.05" };
export function fakeSource(rates: Record<string, string> = FAKE_RATES, now: () => number = Date.now): FxSource {
  return { ratesNow: async () => lockFromEurRates(rates, new Date(now()).toISOString(), "test") };
}
/** A source that always fails, as the API does when it is down. */
export const failingSource = (message = FX_UNAVAILABLE): FxSource => ({ ratesNow: async () => { throw new FxUnavailable(message); } });

/** Takes the rates for a new or reopened offer. The error message is safe to show. */
export async function takeRates(source: FxSource): Promise<{ ok: true; locked: LockedRates } | { ok: false; error: string }> {
  try {
    const locked = await source.ratesNow();
    // Every currency needs both figures; perEur must fit the stored form (payment-plan rateOk: up to 6 decimals).
    if (FOREIGN_CURRENCIES.some(currency => !locked.rates[currency] || !rateValid(locked.rates[currency]!) || !locked.perEur[currency] || !rateOk(locked.perEur[currency]!))) return { ok: false, error: FX_UNAVAILABLE };
    return { ok: true, locked };
  } catch (error) {
    console.error(JSON.stringify({ event: "fx_rates_failed" }));
    return { ok: false, error: error instanceof FxUnavailable ? error.message : FX_UNAVAILABLE };
  }
}
