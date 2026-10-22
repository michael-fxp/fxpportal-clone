/**
 * Server-safe phone helpers: no React, no "use client". Exposed as `@fxp/design-system/phone` so the portal can
 * run the same validation on the server that PhoneField runs in the browser.
 */
import { phoneCountries } from "./data/phone-countries";
export { phoneCountries };
export type { PhoneCountry } from "./data/phone-countries";

const strip = (value: string) => value.replace(/[\s().-]/g, "");
export const findCountry = (iso: string | undefined) => phoneCountries.find(country => country.iso === (iso || "").toLowerCase());

/** Returns an error message, or "" when the national number is acceptable for the country. */
export function validatePhone(countryIso: string, national: string, required = false): string {
  const country = findCountry(countryIso) || phoneCountries[0], digits = strip(national);
  if (!digits) return required ? "Enter your WhatsApp number." : "";
  if (!/^\d+$/.test(digits)) return "Enter digits only, without the country code.";
  if (["us", "ca", "ph"].includes(country.iso) && digits.length !== 10) return "Enter a 10-digit number without the country code.";
  if (!/^\+[1-9]\d{6,14}$/.test(country.code + digits)) return "Enter a valid number without the country code.";
  return "";
}
