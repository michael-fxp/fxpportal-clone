import { airwallexBase, airwallexLogin } from "./fx-rates";
import type { AirwallexConfig } from "./fx-rates";

/**
 * Issue #344, PR B: the Airwallex calls for a deposit and its conversion to EUR. The login is the one of the exchange rates (`fx-rates.ts`, POST /api/v1/authentication/login),
 * the base URL is AIRWALLEX_BASE_URL (the demo API on staging). Endpoints (Airwallex API reference, checked 1 Dec 2026):
 * - GET  /api/v1/deposits/{id}: `id`, `amount`, `currency`, `reference` (as on the bank statement), `payer.name`, `status` (PENDING, SETTLED, REJECTED, REVERSED), `settled_at`.
 * - POST /api/v1/fx/conversions/create: `request_id` (idempotency key, max 64), `sell_currency`, `buy_currency`, `sell_amount` (the dealt side). Answers `conversion_id`, `status`
 *   (SCHEDULED, SETTLED, CANCELLED, OVERDUE), `buy_amount`, `sell_amount`, `client_rate`, `request_id`.
 * - GET  /api/v1/fx/conversions/{conversion_id}, and GET /api/v1/fx/conversions?request_id=... to find a conversion already asked for.
 * Every call answers null (or `{ ok: false }`) on any failure; it never throws.
 */

export type AirwallexDeposit = { id: string; amountMinor: number; currency: string; reference: string; payerName: string | null; status: string; settledAt: string | null };
export type AirwallexConversion = { id: string; status: string; buyMinor: number | null; buyCurrency: string; sellMinor: number | null; sellCurrency: string; requestId: string | null };
export type ConversionAnswer = { ok: true; conversion: AirwallexConversion } | { ok: false; status: number };
export type AirwallexApi = {
  deposit: (id: string) => Promise<AirwallexDeposit | null>;
  createConversion: (input: { requestId: string; sellCurrency: string; sellMinor: number; buyCurrency: "EUR" }) => Promise<ConversionAnswer>;
  conversion: (id: string) => Promise<AirwallexConversion | null>;
  /** The conversion made with this `request_id`: null when there is none, undefined when the call failed. */
  conversionByRequest: (requestId: string) => Promise<AirwallexConversion | null | undefined>;
};

/** An amount in major units (a JSON number or a decimal string, up to 2 decimals) as minor units; null when it is not one. */
export function minorOf(value: unknown): number | null {
  const text = typeof value === "number" && Number.isFinite(value) ? value.toFixed(2) : typeof value === "string" ? value.trim() : "";
  const match = /^(\d{1,12})(?:\.(\d{1,2})0*)?$/.exec(text);
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
}
/** Minor units as the decimal string Airwallex takes ("2720.00"). */
export const majorText = (minor: number) => `${Math.trunc(minor / 100)}.${String(Math.abs(minor % 100)).padStart(2, "0")}`;

const text = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";
const currencyOf = (value: unknown) => { const code = text(value, 3).toUpperCase(); return /^[A-Z]{3}$/.test(code) ? code : ""; };

function depositOf(body: unknown): AirwallexDeposit | null {
  const row = body as { id?: unknown; amount?: unknown; currency?: unknown; reference?: unknown; description?: unknown; payer?: { name?: unknown } | null; status?: unknown; settled_at?: unknown } | null;
  if (!row || typeof row !== "object") return null;
  const id = text(row.id, 128), amountMinor = minorOf(row.amount), currency = currencyOf(row.currency);
  if (!id || amountMinor === null || !currency) return null;
  // The PRD reads the reference "from the description": Airwallex calls it `reference`; a `description` is read too if one is sent.
  const reference = [text(row.reference, 500), text(row.description, 500)].filter(Boolean).join(" ").slice(0, 500);
  return { id, amountMinor, currency, reference, payerName: text(row.payer?.name, 300) || null, status: text(row.status, 30).toUpperCase(), settledAt: text(row.settled_at, 40) || null };
}
export function conversionOf(body: unknown): AirwallexConversion | null {
  const row = body as { conversion_id?: unknown; id?: unknown; status?: unknown; buy_amount?: unknown; buy_currency?: unknown; sell_amount?: unknown; sell_currency?: unknown; request_id?: unknown } | null;
  if (!row || typeof row !== "object") return null;
  const id = text(row.conversion_id, 128) || text(row.id, 128);
  if (!id) return null;
  return { id, status: text(row.status, 30).toUpperCase(), buyMinor: minorOf(row.buy_amount), buyCurrency: currencyOf(row.buy_currency), sellMinor: minorOf(row.sell_amount), sellCurrency: currencyOf(row.sell_currency), requestId: text(row.request_id, 128) || null };
}

/** The Airwallex client. One login per client (the token lasts 30 minutes; a client lives for one request or one cron run). */
export function airwallexApi(config: AirwallexConfig): AirwallexApi | undefined {
  if (!config.clientId || !config.apiKey) return undefined;
  const call = config.fetch ?? fetch, base = airwallexBase(config);
  let token: Promise<string | null> | null = null;
  const authorised = async (path: string, init: RequestInit = {}) => {
    token ??= airwallexLogin(config);
    const bearer = await token;
    if (!bearer) { token = null; return null; }
    const response = await call(`${base}${path}`, { ...init, headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json", ...(init.headers ?? {}) } }).catch(() => null);
    if (response?.status === 401) token = null;
    return response;
  };
  const read = async (response: Response | null) => response?.ok ? await response.json().catch(() => null) as unknown : null;
  return {
    deposit: async id => depositOf(await read(await authorised(`/api/v1/deposits/${encodeURIComponent(id)}`))),
    async createConversion(input) {
      const response = await authorised("/api/v1/fx/conversions/create", { method: "POST", body: JSON.stringify({ request_id: input.requestId.slice(0, 64), sell_currency: input.sellCurrency, buy_currency: input.buyCurrency, sell_amount: majorText(input.sellMinor) }) });
      const conversion = conversionOf(await read(response));
      return conversion ? { ok: true, conversion } : { ok: false, status: response?.status ?? 0 };
    },
    conversion: async id => conversionOf(await read(await authorised(`/api/v1/fx/conversions/${encodeURIComponent(id)}`))),
    async conversionByRequest(requestId) {
      const response = await authorised(`/api/v1/fx/conversions?request_id=${encodeURIComponent(requestId.slice(0, 64))}`);
      const body = await read(response) as { items?: unknown[] } | null;
      if (!body || !Array.isArray(body.items)) return undefined;
      return body.items.map(conversionOf).find(item => item && (!item.requestId || item.requestId === requestId.slice(0, 64))) ?? null;
    },
  };
}
