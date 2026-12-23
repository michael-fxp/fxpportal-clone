import { z } from "zod";
import { phoneCountries } from "@fxp/design-system/phone";

/**
 * Issue #686: the closer's optional Billing details for the payer (`plan_billing`). Pure. Every field is optional and "" when not given; the rules are the invoice screen's
 * (lib/invoice.ts), so a saved value always passes there. The invoice screen fills from it first. Nothing here is written to GHL.
 */

/** The address limits of the invoice screen, shared with the Billing details. */
export const ADDRESS_LIMITS = { street: 300, city: 120, postcode: 30 } as const;
export type BillingDetails = { street: string; city: string; postcode: string; country: string };
export const EMPTY_BILLING: BillingDetails = { street: "", city: "", postcode: "", country: "" };

/** One line, as the invoice screen's inputs hold it (a newline or a run of spaces becomes one space), within `max`. */
const optionalText = (max: number) => z.string().transform(value => value.replace(/\s+/g, " ").trim()).pipe(z.string().max(max, `Keep this under ${max} characters.`)).default("");
const knownCountry = (value: string) => phoneCountries.some(country => country.iso.toUpperCase() === value);
export const billingSchema = z.strictObject({
  street: optionalText(ADDRESS_LIMITS.street), city: optionalText(ADDRESS_LIMITS.city), postcode: optionalText(ADDRESS_LIMITS.postcode),
  country: z.string().trim().transform(value => value.toUpperCase()).refine(value => !value || knownCountry(value), "Choose a country from the list.").default(""),
});

/** True when the closer gave at least one field. */
export const billingGiven = (billing: BillingDetails | null | undefined): billing is BillingDetails => !!billing && Object.values(billing).some(Boolean);
/** The names of the fields the closer gave, for the evidence line (never the values). */
export const billingFieldNames = (billing: BillingDetails) => (Object.keys(billing) as (keyof BillingDetails)[]).filter(key => billing[key]);
/** One line for staff: "12 Rizal Street, 1200 Makati, Philippines", the given parts only. */
export const billingLine = (billing: BillingDetails, countryName: (iso: string) => string) =>
  [billing.street, [billing.postcode, billing.city].filter(Boolean).join(" "), billing.country ? countryName(billing.country) : ""].filter(Boolean).join(", ");
