import { getCloudflareContext } from "@opennextjs/cloudflare";
import { appBaseUrl, approvalMailer, mailContext } from "./approval-notice-runtime";
import { envValue } from "./runtime-env";
import { newFlowEnabled } from "./payment-flow";
import type { FlowDeps } from "./payment-flow";
import { createLetterPdf } from "./letter-pdf";
import { ghlConfig } from "./ghl";
import { zohoProvider } from "./zoho-books";
import { airwallexSource, fakeSource } from "./fx-rates";
import { airwallexApi } from "./airwallex";
import type { AirwallexApi } from "./airwallex";
import type { FxSource } from "./fx-rates";
import { appEnvironment } from "./environment";
import { airwallexWeb } from "@/lib/airwallex-links";
import type { AirwallexWeb } from "@/lib/airwallex-links";

/**
 * The Worker's settings for the new payment flow (plan 0108). The mailer is the one every email goes through, so the mail guard applies (outside production only the Resend test inbox).
 * The Acceptance Letter PDF comes from the welcome-pdf Worker (service binding WELCOME_PDF); issue #307: the Welcome Pack is the admin's upload (welcome-pack.ts), read from
 * PORTAL_FILES, not that Worker's /generate. A settings problem can only cost an email, never a save.
 */
export async function flowDeps(requestUrl = "http://localhost:3000"): Promise<FlowDeps> {
  const [{ env, ctx }, mailer, context, base, contact, zone] = await Promise.all([
    getCloudflareContext({ async: true }), approvalMailer().catch(() => undefined), mailContext(), appBaseUrl(), envValue("SUPPORT_CONTACT").catch(() => undefined), envValue("BUSINESS_TIME_ZONE").catch(() => undefined),
  ]);
  const baseUrl = base || new URL(requestUrl).origin, worker = (env as { WELCOME_PDF?: Fetcher }).WELCOME_PDF;
  return {
    database: env.DB as D1Database, files: env.PORTAL_FILES as R2Bucket | undefined, mailer, ...context, baseUrl, contact, zone: zone || "Asia/Manila",
    // Issue #152: the Acceptance Letter from the same Worker (POST /letter), as bytes.
    letterPdf: values => createLetterPdf(worker, values),
    defer: work => ctx.waitUntil(work),
    // Phase 3: the player's contact and the WhatsApp requests. Read-only on staging (ghlConfig), so nothing is written to GHL there.
    ghl: ghlConfig,
    // Plan 0109: the switch as it stands (D1 setting or env); off, no parent account is made.
    flowEnabled: () => flowEnabled(env.DB as D1Database),
    // Issue #176: Zoho Books for the Confirmed Payment Invoices. Without credentials, or read-only (always on staging), the invoices wait and the job retries.
    invoices: () => zohoProvider(),
    // Issue #175: the Airwallex rates, taken again when an expired offer is reopened.
    fx: await fxSource(),
    // Issue #344 (PR B): the deposits and conversions, with the same Airwallex credentials and base URL (the demo API on staging). Without credentials: none.
    airwallex: await airwallexClient(),
    // Issue #225: the Acceptance Letter's sender and BCC (plain settings, not secrets). Without LETTER_MAIL_FROM the mailer's RESEND_MAIL_FROM sends it; without LETTER_MAIL_BCC there is no BCC.
    letterMail: { from: await envValue("LETTER_MAIL_FROM").catch(() => undefined), bcc: await envValue("LETTER_MAIL_BCC").catch(() => undefined) },
  };
}

/**
 * Issue #175: the Airwallex rates. AIRWALLEX_CLIENT_ID and AIRWALLEX_API_KEY are dotenvx secrets the owner provides (AIRWALLEX_BASE_URL is optional, for the demo API).
 * Without them every offer stops with a clear error. FX_FAKE_RATES=on gives fixed test rates, outside production only.
 */
export async function fxSource(): Promise<FxSource> {
  const read = (key: string) => envValue(key).catch(() => undefined);
  const [environment, fake, clientId, apiKey, baseUrl] = await Promise.all([appEnvironment(), read("FX_FAKE_RATES"), read("AIRWALLEX_CLIENT_ID"), read("AIRWALLEX_API_KEY"), read("AIRWALLEX_BASE_URL")]);
  if (fake === "on" && environment !== "production") return fakeSource();
  return airwallexSource({ clientId, apiKey, baseUrl });
}

/** Issue #344 (PR B): the Airwallex client for deposits and conversions (AIRWALLEX_CLIENT_ID, AIRWALLEX_API_KEY, AIRWALLEX_BASE_URL), or undefined without credentials. */
export async function airwallexClient(): Promise<AirwallexApi | undefined> {
  const read = (key: string) => envValue(key).catch(() => undefined);
  const [clientId, apiKey, baseUrl] = await Promise.all([read("AIRWALLEX_CLIENT_ID"), read("AIRWALLEX_API_KEY"), read("AIRWALLEX_BASE_URL")]);
  return airwallexApi({ clientId, apiKey, baseUrl });
}

/** Issue #448: the Airwallex web app for staff links (live in production, the sandbox elsewhere; AIRWALLEX_WEB_URL and the two path settings override it). Never throws. */
export async function airwallexWebLinks(): Promise<AirwallexWeb> {
  const read = (key: string) => envValue(key).catch(() => undefined);
  const [environment, base, balancePath, conversionPath] = await Promise.all([appEnvironment(), read("AIRWALLEX_WEB_URL"), read("AIRWALLEX_WEB_BALANCE_PATH"), read("AIRWALLEX_WEB_CONVERSION_PATH")]);
  return airwallexWeb({ environment, base, balancePath, conversionPath });
}

/** The switch (item 13): the D1 setting or PAYMENT_FLOW_V2=on. */
export async function flowEnabled(database: D1Database): Promise<boolean> {
  return newFlowEnabled(database, await envValue("PAYMENT_FLOW_V2").catch(() => undefined));
}

/** The signed-in account for a route handler, as the payment flow needs it. */
export async function sessionUser(request: Request) {
  const { getAuth } = await import("./auth");
  return (await (await getAuth()).api.getSession({ headers: request.headers }))?.user ?? null;
}
/** Issue #270: the signed-in parent of a parent-only route (/api/parent/...). Every other route uses `sessionUser`, which sees no session for a parent. */
export async function parentSessionUser(request: Request) {
  const { getAuth } = await import("./auth");
  return (await (await getAuth()).api.getSession({ headers: request.headers, allowParent: true }))?.user ?? null;
}
