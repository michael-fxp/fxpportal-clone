import { appEnvironment } from "./environment";
import { isReadOnly } from "./ghl";
import { envValue } from "./runtime-env";

/**
 * Zoho Books (issue #176): the invoice of each confirmed receipt. A self-client OAuth refresh token is exchanged for an access token (cached until shortly before it expires);
 * every call names the organization. The settings are Worker secrets or the encrypted env file (runtime-env.ts), as GHL's are; nothing here is ever logged but an event name and
 * an HTTP status. Staging is read-only whatever the setting says (as GHL), so no test can write to the owner's books. Nothing runs unless ZOHO_BOOKS_ENABLED is `true` (issue #217).
 *
 * `InvoiceProvider` is what the invoice job (invoices.ts) uses; tests pass a fake one, or a fake `fetchImpl` to this client.
 */
export type ZohoConfig = {
  clientId: string; clientSecret: string; refreshToken: string; organizationId: string;
  /** The Books API base for the account's data centre, e.g. https://www.zohoapis.eu/books/v3. */
  apiBase: string;
  /** The accounts server of the same data centre, e.g. https://accounts.zoho.eu. */
  accountsBase: string;
  /** The Books item the line uses; without it the line has a name and no item. */
  itemId?: string;
  /** The VAT tax (inclusive) for a VAT decision. Without it a VAT invoice is not issued (it waits, logged). */
  vatTaxId?: string;
  readOnly: boolean;
  fetchImpl?: typeof fetch;
};

export type InvoiceContact = { contactId?: string | null; name: string; email: string; street: string; city: string; postcode: string; country: string; currency: string };
export type InvoiceLine = { contactId: string; reference: string; date: string; currency: string; amountMinor: number; description: string; vat: boolean };
export type InvoiceProvider = {
  /** Creates the contact, or updates the one given (`contactId`, else found by email). Answers its ID. */
  upsertContact(contact: InvoiceContact): Promise<string>;
  /** The invoice whose reference number is `reference` (the payment ID), if one exists: a retry after a lost answer finds it instead of making a second. */
  findInvoiceByReference(reference: string): Promise<{ invoiceId: string; invoiceNumber: string } | null>;
  createInvoice(line: InvoiceLine): Promise<{ invoiceId: string; invoiceNumber: string }>;
  /** Records the payment against the invoice (marked paid). Does nothing and answers "existing" when the invoice has no balance left. */
  recordPayment(input: { invoiceId: string; contactId: string; amountMinor: number; date: string; reference: string; method: string | null }): Promise<string>;
  invoicePdf(invoiceId: string): Promise<Uint8Array>;
  /** Without a VAT tax set up, a VAT invoice cannot be issued. */
  canIssueVat: boolean;
};
export type ProviderAnswer = InvoiceProvider | "disabled" | "unconfigured" | "read_only";

export class ZohoError extends Error { constructor(readonly code: string) { super(code); } }
const log = (event: string, extra: Record<string, unknown> = {}) => console.error(JSON.stringify({ event, ...extra }));

/** Only an https Zoho address (or a loopback stub for a local run) may be a base; anything else is refused, so a mistyped setting cannot send the secret elsewhere. */
export const zohoBaseOk = (value: string, kind: "api" | "accounts") => /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/.*)?$/.test(value)
  || (kind === "api" ? /^https:\/\/(www\.)?zohoapis\.[a-z.]{2,10}\/books\/v3$/ : /^https:\/\/accounts\.zoho\.[a-z.]{2,10}$/).test(value);

/**
 * Issue #217: the ZOHO_BOOKS_ENABLED switch. On only for the value `true` (any case, spaces trimmed); unset, empty or anything else is off. Off is the default: no invoice row,
 * no Zoho call, no retry (invoices.ts). A change needs a redeploy, as GHL_READ_ONLY does.
 */
export const zohoBooksEnabled = (value: string | undefined) => value?.trim().toLowerCase() === "true";

type SettingReader = (name: string) => Promise<string | undefined>;

/**
 * Issue #285: whether invoicing is on, for the copy of the player's invoice details screen and the staff invoice views. The same switch as `zohoConfig`; unset, empty or
 * unreadable is off. Never throws. `read` is for tests.
 */
export async function invoicingOn(read: SettingReader = envValue): Promise<boolean> {
  try { return zohoBooksEnabled(await read("ZOHO_BOOKS_ENABLED")); } catch { console.error(JSON.stringify({ event: "zoho_flag_failed" })); return false; }
}

/**
 * The Zoho settings, or why there are none. `"disabled"` (issue #217) is checked first: the switch is off, or cannot be read. `"unconfigured"`: the switch is on but a credential
 * or a base is missing or wrong; that is logged as `zoho_enabled_unconfigured` and the invoices wait without a try. Never throws. `read` and `environment` are for tests.
 */
export async function zohoConfig(read: SettingReader = envValue, environment: () => Promise<string> = appEnvironment): Promise<ZohoConfig | "disabled" | "unconfigured"> {
  try {
    if (!zohoBooksEnabled(await read("ZOHO_BOOKS_ENABLED"))) return "disabled";
  } catch { log("zoho_flag_failed"); return "disabled"; }
  try {
    const names = ["ZOHO_BOOKS_CLIENT_ID", "ZOHO_BOOKS_CLIENT_SECRET", "ZOHO_BOOKS_REFRESH_TOKEN", "ZOHO_BOOKS_ORGANIZATION_ID", "ZOHO_BOOKS_API_BASE", "ZOHO_ACCOUNTS_BASE", "ZOHO_BOOKS_ITEM_ID", "ZOHO_BOOKS_VAT_TAX_ID", "ZOHO_BOOKS_READ_ONLY"] as const;
    const [clientId, clientSecret, refreshToken, organizationId, apiBase, accountsBase, itemId, vatTaxId, readOnly] = await Promise.all(names.map(name => read(name)));
    const api = (apiBase || "https://www.zohoapis.com/books/v3").replace(/\/+$/, ""), accounts = (accountsBase || "https://accounts.zoho.com").replace(/\/+$/, "");
    if (!clientId || !clientSecret || !refreshToken || !organizationId || !zohoBaseOk(api, "api") || !zohoBaseOk(accounts, "accounts")) { log("zoho_enabled_unconfigured"); return "unconfigured"; }
    return { clientId, clientSecret, refreshToken, organizationId, apiBase: api, accountsBase: accounts, itemId, vatTaxId, readOnly: isReadOnly(readOnly) || (await environment()) === "staging" };
  } catch { log("zoho_config_failed"); return "unconfigured"; }
}

/** The provider for the Worker: the client, or why there is none. */
export async function zohoProvider(read?: SettingReader, environment?: () => Promise<string>): Promise<ProviderAnswer> {
  const config = await zohoConfig(read, environment);
  if (config === "disabled" || config === "unconfigured") return config;
  return config.readOnly ? "read_only" : zohoClient(config);
}

const tokens = new Map<string, { token: string; until: number }>();
export const clearZohoTokens = () => tokens.clear();
const decimal = (minor: number) => Number((minor / 100).toFixed(2));

/** The Zoho Books client. Every call has a 15-second limit; a 401 refreshes the token once. */
export function zohoClient(config: ZohoConfig, now: () => number = Date.now): InvoiceProvider {
  const call = config.fetchImpl ?? fetch, cacheKey = `${config.accountsBase}|${config.clientId}|${config.organizationId}`;
  async function token(force = false): Promise<string> {
    const cached = tokens.get(cacheKey);
    if (!force && cached && cached.until > now()) return cached.token;
    const params = new URLSearchParams({ refresh_token: config.refreshToken, client_id: config.clientId, client_secret: config.clientSecret, grant_type: "refresh_token" });
    const response = await call(`${config.accountsBase}/oauth/v2/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: params.toString(), signal: AbortSignal.timeout(15_000) });
    const body = await response.json().catch(() => ({})) as { access_token?: string; expires_in?: number };
    if (!response.ok || !body.access_token) { log("zoho_token_failed", { status: response.status }); throw new ZohoError("token"); }
    tokens.set(cacheKey, { token: body.access_token, until: now() + Math.max((body.expires_in ?? 3600) - 120, 60) * 1000 });
    return body.access_token;
  }
  async function request(method: string, path: string, init: { query?: Record<string, string>; json?: unknown; raw?: boolean } = {}, retried = false): Promise<Response> {
    const url = new URL(`${config.apiBase}${path}`);
    url.searchParams.set("organization_id", config.organizationId);
    for (const [key, value] of Object.entries(init.query ?? {})) url.searchParams.set(key, value);
    const response = await call(url.href, {
      method, signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Zoho-oauthtoken ${await token(retried)}`, ...(init.json !== undefined ? { "content-type": "application/json" } : {}), ...(init.raw ? { accept: "application/pdf" } : { accept: "application/json" }) },
      ...(init.json !== undefined ? { body: JSON.stringify(init.json) } : {}),
    });
    if (response.status === 401 && !retried) return request(method, path, init, true);
    if (!response.ok) { log("zoho_request_failed", { method, path: path.replace(/\/\d+/g, "/:id"), status: response.status }); throw new ZohoError(`http_${response.status}`); }
    return response;
  }
  const data = async <T>(method: string, path: string, init: { query?: Record<string, string>; json?: unknown } = {}) => await (await request(method, path, init)).json() as T;
  let currencies: Promise<Map<string, string>> | undefined;
  const currencyId = async (code: string) => {
    currencies ??= data<{ currencies?: { currency_id: string; currency_code: string }[] }>("GET", "/settings/currencies").then(body => new Map((body.currencies ?? []).map(item => [item.currency_code, item.currency_id])));
    const id = (await currencies).get(code);
    if (!id) throw new ZohoError("currency_missing");
    return id;
  };
  return {
    canIssueVat: !!config.vatTaxId,
    async upsertContact(contact) {
      const body = {
        contact_name: contact.name, contact_type: "customer",
        billing_address: { address: contact.street, city: contact.city, zip: contact.postcode, country: contact.country },
        contact_persons: [{ first_name: contact.name, email: contact.email, is_primary_contact: true }],
      };
      let id = contact.contactId ?? null;
      if (!id) {
        const found = await data<{ contacts?: { contact_id: string }[] }>("GET", "/contacts", { query: { email: contact.email } });
        id = found.contacts?.[0]?.contact_id ?? null;
      }
      if (id) {
        // The contact persons are left as they are on an update (Zoho keeps them by ID); the name and the address change.
        await data("PUT", `/contacts/${encodeURIComponent(id)}`, { json: { contact_name: body.contact_name, billing_address: body.billing_address } });
        return id;
      }
      const made = await data<{ contact?: { contact_id: string } }>("POST", "/contacts", { json: { ...body, currency_id: await currencyId(contact.currency) } });
      if (!made.contact?.contact_id) throw new ZohoError("contact_missing");
      return made.contact.contact_id;
    },
    async findInvoiceByReference(reference) {
      const found = await data<{ invoices?: { invoice_id: string; invoice_number: string; reference_number?: string; status?: string }[] }>("GET", "/invoices", { query: { reference_number: reference } });
      const invoice = (found.invoices ?? []).find(item => item.reference_number === reference && item.status !== "void");
      return invoice ? { invoiceId: invoice.invoice_id, invoiceNumber: invoice.invoice_number } : null;
    },
    async createInvoice(line) {
      if (line.vat && !config.vatTaxId) throw new ZohoError("vat_tax_missing");
      const item = {
        ...(config.itemId ? { item_id: config.itemId } : { name: "FUTXPERFORM Program" }),
        description: line.description, rate: decimal(line.amountMinor), quantity: 1,
        // Decision Q10: VAT is tax inclusive, so the total stays the amount received.
        ...(line.vat ? { tax_id: config.vatTaxId } : {}),
      };
      const made = await data<{ invoice?: { invoice_id: string; invoice_number: string } }>("POST", "/invoices", {
        json: { customer_id: line.contactId, reference_number: line.reference, date: line.date, is_inclusive_tax: line.vat, line_items: [item] },
      });
      if (!made.invoice?.invoice_id) throw new ZohoError("invoice_missing");
      await request("POST", `/invoices/${encodeURIComponent(made.invoice.invoice_id)}/status/sent`);
      return { invoiceId: made.invoice.invoice_id, invoiceNumber: made.invoice.invoice_number };
    },
    async recordPayment(input) {
      const invoice = await data<{ invoice?: { balance?: number } }>("GET", `/invoices/${encodeURIComponent(input.invoiceId)}`);
      if ((invoice.invoice?.balance ?? 0) <= 0) return "existing";
      const made = await data<{ payment?: { payment_id: string } }>("POST", "/customerpayments", {
        json: { customer_id: input.contactId, payment_mode: input.method === "card" ? "creditcard" : "banktransfer", amount: decimal(input.amountMinor), date: input.date, reference_number: input.reference, invoices: [{ invoice_id: input.invoiceId, amount_applied: decimal(input.amountMinor) }] },
      });
      if (!made.payment?.payment_id) throw new ZohoError("payment_missing");
      return made.payment.payment_id;
    },
    async invoicePdf(invoiceId) {
      const response = await request("GET", `/invoices/${encodeURIComponent(invoiceId)}`, { query: { accept: "pdf" }, raw: true });
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length < 5 || String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") throw new ZohoError("pdf_invalid");
      return bytes;
    },
  };
}
