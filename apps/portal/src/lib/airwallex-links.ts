/**
 * Issue #448 (R2 §5.1 and §5.1a): the one place that builds links into the Airwallex web app, for staff. No token or secret is ever in a link: the person signs in to Airwallex.
 *
 * The web app base (Airwallex docs, "Sandbox environment overview", checked 7 Dec 2026, https://www.airwallex.com/docs/developer-tools/sandbox-environment):
 * - live: https://www.airwallex.com/app (production)
 * - sandbox (the old "demo" environment): https://www.sandbox.airwallex.com/app (staging and local)
 * AIRWALLEX_WEB_URL overrides the base. The page paths are AIRWALLEX_WEB_BALANCE_PATH (`{currency}` is the 3-letter code) and AIRWALLEX_WEB_CONVERSION_PATH (`{id}` is the
 * conversion ID), so the owner can correct them without a code change. The defaults follow the web app menus the docs name (Wallet > Balances, Wallet > Conversions).
 */

export const AIRWALLEX_WEB_LIVE = "https://www.airwallex.com/app";
export const AIRWALLEX_WEB_SANDBOX = "https://www.sandbox.airwallex.com/app";
export const BALANCE_PATH = "/wallet/balances/{currency}";
export const CONVERSION_PATH = "/wallet/conversions/{id}";
export const BALANCE_LINK_TEXT = "Open Airwallex balance";
export const CONVERSION_LINK_TEXT = "View conversion in Airwallex";

/** The Airwallex web app as the server read it: plain, serialisable values, so a page can pass it to a client component. */
export type AirwallexWeb = { base: string; balancePath: string; conversionPath: string };

const httpsUrl = (value: string | undefined) => {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash ? url.toString().replace(/\/+$/, "") : null;
  } catch { return null; }
};
const path = (value: string | undefined, placeholder: string, fallback: string) => {
  const text = value?.trim();
  return text && text.startsWith("/") && text.includes(placeholder) && !/\s/.test(text) ? text : fallback;
};

/** The web app for an environment: production the live one, everywhere else the sandbox; AIRWALLEX_WEB_URL (an https URL) wins. A bad value falls back to the default. */
export function airwallexWeb(input: { environment: string; base?: string; balancePath?: string; conversionPath?: string }): AirwallexWeb {
  return {
    base: httpsUrl(input.base) ?? (input.environment === "production" ? AIRWALLEX_WEB_LIVE : AIRWALLEX_WEB_SANDBOX),
    balancePath: path(input.balancePath, "{currency}", BALANCE_PATH),
    conversionPath: path(input.conversionPath, "{id}", CONVERSION_PATH),
  };
}

/** The balance of one currency (a 3-letter code), else null. */
export function airwallexBalanceUrl(web: AirwallexWeb | null | undefined, currency: string | null | undefined): string | null {
  const code = currency?.trim().toUpperCase();
  if (!web || !code || !/^[A-Z]{3}$/.test(code)) return null;
  return `${web.base}${web.balancePath.replaceAll("{currency}", code)}`;
}

/** One conversion by its Airwallex ID (escaped), else null. */
export function airwallexConversionUrl(web: AirwallexWeb | null | undefined, conversionId: unknown): string | null {
  const id = typeof conversionId === "string" ? conversionId.trim() : "";
  if (!web || !id || id.length > 128) return null;
  return `${web.base}${web.conversionPath.replaceAll("{id}", encodeURIComponent(id))}`;
}
